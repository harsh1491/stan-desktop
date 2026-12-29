import { Button } from "@components/UI/Button.tsx";
import { ConfirmDialog } from "@components/UI/ConfirmDialog.tsx";
import { useAccessRole } from "@core/auth/accessStore.ts";
import { useToast } from "@core/hooks/useToast.ts";
import { useMessagingActions } from "@core/kmp/hooks";
import type { NodeRow } from "@core/nodes/nodeRow.ts";
import { Types } from "@core/protobuf.ts";
import { cn } from "@core/utils/cn.ts";
import { formatNodeId } from "@core/utils/nodeIdentity.ts";
import { Result } from "better-result";
import {
  MessageSquareIcon,
  RadioIcon,
  SendIcon,
  ShieldAlertIcon,
  XIcon,
} from "lucide-react";
import {
  type FormEvent,
  type SyntheticEvent,
  useEffect,
  useRef,
  useState,
} from "react";

const QUICK_MESSAGES = [
  "Need assist",
  "Area Clear",
  "Moving to position",
  "Alert",
] as const;

const INTERROGATE_MESSAGE = "INTERROGATE";
const INTERROGATE_COUNT = 5;
const INTERROGATE_DELAY_MS = 2000;

export interface UnitActionPopupProps {
  row: NodeRow;
  connected: boolean;
  onClose: () => void;
}

/**
 * Popup shown when clicking another unit's marker on the map.
 * Lets the operator send quick or custom direct messages inline, run a 5x
 * INTERROGATE sequence, or send a confirmed WIPE:!nodeid command.
 */
export const UnitActionPopup = ({
  row,
  connected,
  onClose,
}: UnitActionPopupProps) => {
  const isAdmin = useAccessRole() === "admin";
  const actions = useMessagingActions();
  const { toast } = useToast();
  const popupRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const mountedRef = useRef(true);
  const stopInterrogateRef = useRef(false);
  const cancelWaitRef = useRef<(() => void) | null>(null);

  const [composerOpen, setComposerOpen] = useState(false);
  const [messageText, setMessageText] = useState("");
  const [sending, setSending] = useState(false);
  const [interrogateStep, setInterrogateStep] = useState<number | null>(null);
  const [confirmWipe, setConfirmWipe] = useState(false);

  const busy = sending || interrogateStep !== null;
  const nodeId = formatNodeId(row.num);
  const wipeCommand = `WIPE:${nodeId}`;

  useEffect(() => {
    if (!isAdmin) {
      setConfirmWipe(false);
    }
  }, [isAdmin]);

  // Track mount lifecycle safely across React StrictMode and cancel active
  // interrogation timers when the popup closes or switches nodes.
  useEffect(() => {
    mountedRef.current = true;
    stopInterrogateRef.current = false;
    return () => {
      mountedRef.current = false;
      stopInterrogateRef.current = true;
      cancelWaitRef.current?.();
    };
  }, []);

  // Stop native pointer/mouse/touch/wheel events before MapLibre's container
  // listeners see them, while leaving `click` alone so React handlers still run.
  useEffect(() => {
    const node = popupRef.current;
    if (!node) return;
    const stopNative = (event: Event) => {
      event.stopPropagation();
    };
    const activeEvents = ["mousedown", "pointerdown", "dblclick"] as const;
    const passiveEvents = ["touchstart", "wheel"] as const;

    for (const name of activeEvents) {
      node.addEventListener(name, stopNative);
    }
    for (const name of passiveEvents) {
      node.addEventListener(name, stopNative, { passive: true });
    }
    return () => {
      for (const name of activeEvents) {
        node.removeEventListener(name, stopNative);
      }
      for (const name of passiveEvents) {
        node.removeEventListener(name, stopNative);
      }
    };
  }, []);

  const stopBubble = (event: SyntheticEvent) => {
    event.stopPropagation();
  };

  const focusInput = () => {
    requestAnimationFrame(() => {
      inputRef.current?.focus();
    });
  };

  const waitWithCancel = (ms: number): Promise<boolean> =>
    new Promise((resolve) => {
      let done = false;
      const finish = (completed: boolean) => {
        if (done) return;
        done = true;
        cancelWaitRef.current = null;
        resolve(completed);
      };
      const timer = globalThis.setTimeout(() => finish(true), ms);
      cancelWaitRef.current = () => {
        globalThis.clearTimeout(timer);
        finish(false);
      };
    });

  const sendDirect = async (
    text: string,
    options: { isWipe?: boolean; clearInput?: boolean; refocus?: boolean } = {},
  ) => {
    const { isWipe = false, clearInput = false, refocus = false } = options;
    if (isWipe && !isAdmin) return;
    const trimmed = text.trim();
    if (!trimmed || !connected || busy) return;

    setSending(true);
    try {
      const result = await actions.sendText({
        text: trimmed,
        destination: row.num,
        channel: Types.ChannelNumber.Primary,
      });
      if (!mountedRef.current) return;

      if (Result.isError(result)) {
        toast({
          title: isWipe ? "Wipe command failed" : "Message failed",
          description: isWipe
            ? `Could not send ${wipeCommand} to ${row.name}.`
            : `Could not send message to ${row.name}.`,
        });
        return;
      }
      if (isWipe) {
        toast({
          title: "Emergency wipe sent",
          description: `Sent ${wipeCommand} to ${row.name}.`,
        });
      } else {
        if (clearInput) {
          setMessageText("");
        }
        toast({
          title: "Message sent",
          description: `Sent "${trimmed}" to ${row.name}.`,
        });
      }
    } finally {
      if (mountedRef.current) {
        setSending(false);
        if (refocus) {
          focusInput();
        }
      }
    }
  };

  const runInterrogate = async () => {
    if (!connected || busy) return;
    stopInterrogateRef.current = false;
    let sentCount = 0;

    for (let i = 1; i <= INTERROGATE_COUNT; i++) {
      if (stopInterrogateRef.current) break;
      if (mountedRef.current) {
        setInterrogateStep(i);
      }

      try {
        const result = await actions.sendText({
          text: INTERROGATE_MESSAGE,
          destination: row.num,
          channel: Types.ChannelNumber.Primary,
        });
        if (!Result.isError(result)) {
          sentCount += 1;
        }
      } catch {
        // Continue remaining attempts unless cancelled.
      }

      if (i < INTERROGATE_COUNT && !stopInterrogateRef.current) {
        const completed = await waitWithCancel(INTERROGATE_DELAY_MS);
        if (!completed) break;
      }
    }

    const wasStopped = stopInterrogateRef.current;
    stopInterrogateRef.current = false;
    if (!mountedRef.current) return;

    setInterrogateStep(null);
    if (wasStopped) {
      toast({
        title: "Interrogate stopped",
        description: `Sent ${sentCount}/${INTERROGATE_COUNT} ${INTERROGATE_MESSAGE} messages to ${row.name}.`,
      });
    } else if (sentCount === 0) {
      toast({
        title: "Interrogate failed",
        description: `Could not send ${INTERROGATE_MESSAGE} to ${row.name}.`,
      });
    } else {
      toast({
        title: "Interrogate complete",
        description: `Sent ${sentCount}/${INTERROGATE_COUNT} ${INTERROGATE_MESSAGE} messages to ${row.name}.`,
      });
    }
  };

  const handleInterrogateClick = () => {
    if (interrogateStep !== null) {
      stopInterrogateRef.current = true;
      cancelWaitRef.current?.();
      return;
    }
    void runInterrogate();
  };

  const handleToggleComposer = () => {
    setComposerOpen((open) => {
      const next = !open;
      if (next) {
        focusInput();
      }
      return next;
    });
  };

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();
    void sendDirect(messageText, { clearInput: true, refocus: true });
  };

  return (
    <>
      <div
        ref={popupRef}
        role="dialog"
        aria-label={row.name}
        onClick={stopBubble}
        onDoubleClick={stopBubble}
        onPointerDown={stopBubble}
        onMouseDown={stopBubble}
        onWheel={stopBubble}
        onKeyDown={(event) => {
          event.stopPropagation();
          if (event.key === "Escape") {
            onClose();
          }
        }}
        className="w-full min-w-[250px] cursor-default rounded-panel border border-control bg-surface p-3 text-primary shadow-dialog select-auto md:w-[296px]"
      >
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <div className="flex items-center gap-1.5">
              <span
                aria-hidden="true"
                className="size-2.5 shrink-0 rounded-full bg-[#2b7fff]"
              />
              <span className="truncate text-sm font-semibold text-primary">
                {row.name}
              </span>
            </div>
            <div className="mt-0.5 pl-4 font-mono text-[11px] text-muted">
              {nodeId}
            </div>
          </div>
          <button
            type="button"
            aria-label="Close"
            onClick={onClose}
            className="flex size-7 shrink-0 items-center justify-center rounded-md text-muted hover:bg-raised hover:text-primary"
          >
            <XIcon className="size-4" aria-hidden="true" />
          </button>
        </div>

        <div className="mt-3 flex flex-col gap-2">
          <Button
            variant="primary"
            size="sm"
            className="w-full justify-center"
            icon={<MessageSquareIcon className="size-4" aria-hidden="true" />}
            onClick={handleToggleComposer}
          >
            Message unit
          </Button>

          {composerOpen ? (
            <div className="flex flex-col gap-2 rounded-control border border-subtle bg-app/50 p-2">
              <div className="flex flex-col gap-1">
                <span className="text-[10px] font-semibold tracking-wide text-muted uppercase">
                  Quick send
                </span>
                <div className="grid grid-cols-2 gap-1.5">
                  {QUICK_MESSAGES.map((msg) => {
                    const isAlert = msg === "Alert";
                    return (
                      <button
                        key={msg}
                        type="button"
                        disabled={!connected || busy}
                        onClick={() => void sendDirect(msg)}
                        className={cn(
                          "min-h-[34px] cursor-pointer rounded-control border px-2 py-1 text-center text-[11px] leading-tight font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-focus disabled:cursor-not-allowed disabled:opacity-50",
                          isAlert
                            ? "border-danger/50 bg-danger/10 text-danger hover:bg-danger/20"
                            : "border-input bg-surface text-primary hover:border-accent hover:bg-raised",
                        )}
                      >
                        {msg}
                      </button>
                    );
                  })}
                </div>
              </div>

              <form
                onSubmit={handleSubmit}
                className="flex items-center gap-1.5"
              >
                <input
                  ref={inputRef}
                  type="text"
                  disabled={!connected}
                  readOnly={busy}
                  value={messageText}
                  onChange={(event) => setMessageText(event.target.value)}
                  onClick={stopBubble}
                  placeholder={`Message ${row.name}...`}
                  className="min-h-[36px] min-w-0 flex-1 cursor-text rounded-control border border-input bg-surface px-2.5 text-xs text-primary select-text placeholder:text-muted focus:border-accent focus:outline-none disabled:opacity-60"
                />
                <Button
                  type="submit"
                  variant="primary"
                  size="sm"
                  disabled={
                    !connected || busy || messageText.trim().length === 0
                  }
                  className="min-h-[36px] shrink-0 px-2.5"
                  icon={<SendIcon className="size-3.5" aria-hidden="true" />}
                  aria-label="Send message"
                >
                  Send
                </Button>
              </form>
            </div>
          ) : null}

          <Button
            variant="secondary"
            size="sm"
            disabled={!connected || sending}
            className={cn(
              "w-full justify-center border border-warning/50 text-warning hover:bg-warning/10",
              interrogateStep !== null && "bg-warning/10",
            )}
            icon={<RadioIcon className="size-4" aria-hidden="true" />}
            onClick={handleInterrogateClick}
          >
            {interrogateStep !== null
              ? `Interrogating (${interrogateStep}/${INTERROGATE_COUNT}) · Stop`
              : "Interrogate"}
          </Button>

          {isAdmin ? (
            <Button
              variant="secondary"
              size="sm"
              disabled={!connected || busy}
              className="w-full justify-center border border-danger/50 text-danger hover:bg-danger/10"
              icon={<ShieldAlertIcon className="size-4" aria-hidden="true" />}
              onClick={() => setConfirmWipe(true)}
            >
              Emergency wipe
            </Button>
          ) : null}

          {!connected ? (
            <p className="m-0 text-center text-[11px] text-muted">
              {isAdmin
                ? "Connect a radio to send messages or wipe commands."
                : "Connect a radio to send messages."}
            </p>
          ) : null}
        </div>
      </div>

      {isAdmin ? (
        <ConfirmDialog
          open={isAdmin && confirmWipe}
          onOpenChange={setConfirmWipe}
          title="Emergency wipe?"
          description={`Send "${wipeCommand}" as a direct message to ${row.name}?`}
          confirmLabel="Send Wipe"
          tone="danger"
          onConfirm={() => {
            setConfirmWipe(false);
            if (!isAdmin) return;
            void sendDirect(wipeCommand, { isWipe: true });
          }}
        />
      ) : null}
    </>
  );
};
