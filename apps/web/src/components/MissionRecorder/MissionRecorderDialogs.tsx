import { Button } from "@components/UI/Button.tsx";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@components/UI/Dialog.tsx";
import { Spinner } from "@components/UI/Spinner.tsx";
import { useToast } from "@core/hooks/useToast.ts";
import {
  clearMissionError,
  closeCreateMissionDialog,
  closeMissionOptionsDialog,
  closeSelectMissionDialog,
  createMissionRecording,
  getMissionRecorderState,
  importMissionDbFile,
  openCreateMissionDialog,
  openSelectMissionDialog,
  refreshMissionList,
  resumeMissionRecording,
  selectMissionOption,
  useMissionRecorderState,
} from "@core/missionRecorder/missionRecorderStore.ts";
import {
  formatMissionDate,
  formatMissionSize,
  INVALID_MISSION_NAME_ERROR,
  isSameMissionOption,
  missionOptionKey,
  sanitizeMissionName,
} from "@core/missionRecorder/missionRecorderUtils.ts";
import { cn } from "@core/utils/cn.ts";
import { RefreshCwIcon, UploadIcon } from "lucide-react";
import {
  type ChangeEvent,
  type FormEvent,
  useEffect,
  useRef,
  useState,
} from "react";

/**
 * Mounted once at root app layout (outside AppRail / BottomTabBar) so window
 * resizes, desktop/mobile breakpoint switches, and mobile keyboards never
 * unmount open dialogs or wipe typed input.
 */
export const MissionRecorderDialogs = () => {
  const state = useMissionRecorderState();
  const { toast } = useToast();

  // Keep draft name at root level so resizes/keyboard opens never lose text.
  const [dbNameInput, setDbNameInput] = useState("");
  const [localNameError, setLocalNameError] = useState("");
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Initialize sequence refs from current state so reloads never replay old toasts.
  const initial = getMissionRecorderState();
  const lastSavedSeqRef = useRef(initial.savedToastSeq);
  const lastErrorSeqRef = useRef(initial.errorToastSeq);
  const lastNoticeSeqRef = useRef(initial.noticeSeq);

  useEffect(() => {
    if (state.savedToastSeq === lastSavedSeqRef.current) return;
    lastSavedSeqRef.current = state.savedToastSeq;
    if (state.lastSavedLocation) {
      toast({
        title: `Mission saved: ${state.lastSavedLocation}`,
      });
    }
  }, [state.savedToastSeq, state.lastSavedLocation, toast]);

  useEffect(() => {
    if (state.errorToastSeq === lastErrorSeqRef.current) return;
    lastErrorSeqRef.current = state.errorToastSeq;
    if (state.errorMsg) {
      toast({
        title: state.errorMsg,
      });
    }
  }, [state.errorToastSeq, state.errorMsg, toast]);

  useEffect(() => {
    if (state.noticeSeq === lastNoticeSeqRef.current) return;
    lastNoticeSeqRef.current = state.noticeSeq;
    if (state.noticeMsg) {
      toast({
        title: state.noticeMsg,
      });
    }
  }, [state.noticeSeq, state.noticeMsg, toast]);

  const sanitized = sanitizeMissionName(dbNameInput);
  const activeCreateError =
    localNameError || (state.createDialogOpen ? state.errorMsg : "");

  const handleOpenCreate = () => {
    setDbNameInput("");
    setLocalNameError("");
    clearMissionError();
    openCreateMissionDialog();
  };

  const handleCreateSubmit = (event: FormEvent) => {
    event.preventDefault();
    const check = sanitizeMissionName(dbNameInput);
    if (!check.valid) {
      setLocalNameError(INVALID_MISSION_NAME_ERROR);
      return;
    }
    setLocalNameError("");
    void createMissionRecording(dbNameInput);
  };

  const handleImportFile = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    void importMissionDbFile(file);
  };

  return (
    <>
      <input
        ref={fileInputRef}
        type="file"
        accept=".db,application/x-sqlite3,application/octet-stream"
        className="hidden"
        onChange={handleImportFile}
      />

      {/* Dialog 1: Start Mission Options */}
      <Dialog
        open={state.optionsDialogOpen}
        onOpenChange={(open) => {
          if (!open) closeMissionOptionsDialog();
        }}
      >
        <DialogContent className="max-w-[420px] rounded-[4px] border border-control bg-surface p-5">
          <DialogHeader>
            <DialogTitle className="font-mono text-sm tracking-widest uppercase">
              START MISSION
            </DialogTitle>
            <DialogDescription className="text-xs leading-relaxed text-secondary">
              Start a fresh database file or continue recording into an existing
              .db file.
            </DialogDescription>
          </DialogHeader>

          <div className="flex flex-col gap-2.5 pt-1">
            <Button
              variant="primary"
              className="w-full rounded-[3px] font-mono text-xs tracking-wider uppercase"
              onClick={handleOpenCreate}
            >
              CREATE MISSION
            </Button>
            <Button
              variant="outline"
              className="w-full rounded-[3px] font-mono text-xs tracking-wider uppercase"
              onClick={() => openSelectMissionDialog()}
            >
              SELECT MISSION
            </Button>
          </div>

          <DialogFooter className="pt-1">
            <Button
              variant="ghost"
              size="sm"
              className="rounded-[3px] font-mono text-xs tracking-wider uppercase"
              onClick={() => closeMissionOptionsDialog()}
            >
              CANCEL
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Dialog 2: Create Mission */}
      <Dialog
        open={state.createDialogOpen}
        onOpenChange={(open) => {
          if (!open) {
            setLocalNameError("");
            closeCreateMissionDialog();
          }
        }}
      >
        <DialogContent className="max-w-[440px] rounded-[4px] border border-control bg-surface p-5">
          <form onSubmit={handleCreateSubmit} className="flex flex-col gap-4">
            <DialogHeader>
              <DialogTitle className="font-mono text-sm tracking-widest uppercase">
                CREATE MISSION
              </DialogTitle>
              <DialogDescription className="text-xs leading-relaxed text-secondary">
                Enter a name for the database file (this will not change your
                Mission ID).
              </DialogDescription>
            </DialogHeader>

            <div className="flex flex-col gap-1.5">
              <label
                htmlFor="mission-db-name-input"
                className="font-mono text-[11px] font-semibold tracking-wider text-secondary uppercase"
              >
                Database Name
              </label>
              <input
                id="mission-db-name-input"
                type="text"
                autoFocus
                value={dbNameInput}
                onChange={(event) => {
                  setDbNameInput(event.target.value);
                  if (localNameError) setLocalNameError("");
                  clearMissionError();
                }}
                placeholder="e.g. Alpha_Patrol"
                className={cn(
                  "h-10 w-full rounded-[3px] border bg-app px-3 text-sm text-primary placeholder:text-muted focus:outline-none",
                  activeCreateError
                    ? "border-danger focus:border-danger"
                    : "border-input focus:border-accent",
                )}
              />
              {activeCreateError ? (
                <p role="alert" className="m-0 text-xs text-danger">
                  {activeCreateError}
                </p>
              ) : sanitized.valid ? (
                <p className="m-0 font-mono text-[11px] text-muted">
                  File: {sanitized.fileName}
                </p>
              ) : null}
            </div>

            <DialogFooter className="gap-2">
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="rounded-[3px] font-mono text-xs tracking-wider uppercase"
                onClick={() => {
                  setLocalNameError("");
                  closeCreateMissionDialog();
                }}
              >
                CANCEL
              </Button>
              <Button
                type="submit"
                variant="primary"
                size="sm"
                className="rounded-[3px] font-mono text-xs tracking-wider uppercase"
              >
                START
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Dialog 3: Select Existing Mission DB */}
      <Dialog
        open={state.selectDialogOpen}
        onOpenChange={(open) => {
          if (!open) closeSelectMissionDialog();
        }}
      >
        <DialogContent className="max-w-[500px] rounded-[4px] border border-control bg-surface p-5">
          <div className="flex items-start justify-between gap-3 pr-7">
            <DialogHeader className="text-left">
              <DialogTitle className="font-mono text-sm tracking-widest uppercase">
                SELECT MISSION DB
              </DialogTitle>
              <DialogDescription className="sr-only">
                Choose an existing mission SQLite database file to resume.
              </DialogDescription>
            </DialogHeader>
            <div className="flex shrink-0 items-center gap-1.5">
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={state.isLoadingList}
                className="h-8 rounded-[3px] px-2 font-mono text-[10px] tracking-wider uppercase"
                icon={<UploadIcon className="size-3.5" aria-hidden="true" />}
                onClick={() => fileInputRef.current?.click()}
              >
                IMPORT
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={state.isLoadingList}
                className="h-8 rounded-[3px] px-2 font-mono text-[10px] tracking-wider uppercase"
                icon={
                  <RefreshCwIcon
                    className={cn(
                      "size-3.5",
                      state.isLoadingList && "animate-spin",
                    )}
                    aria-hidden="true"
                  />
                }
                onClick={() => void refreshMissionList()}
              >
                REFRESH
              </Button>
            </div>
          </div>

          <div className="min-h-[140px]">
            {state.isLoadingList ? (
              <div className="flex h-[180px] items-center justify-center">
                <Spinner size="lg" />
              </div>
            ) : state.availableMissions.length === 0 ? (
              <div className="flex h-[140px] flex-col items-center justify-center rounded-[3px] border border-dashed border-subtle p-4 text-center text-xs text-muted">
                No .db mission files found yet.
              </div>
            ) : (
              <div className="flex max-h-[320px] flex-col gap-2 overflow-y-auto pr-1">
                {state.availableMissions.map((option) => {
                  const selected = isSameMissionOption(
                    state.selectedMission,
                    option,
                  );
                  const isStaging = option.source === "STAGING";
                  return (
                    <button
                      key={missionOptionKey(option)}
                      type="button"
                      onClick={() => selectMissionOption(option)}
                      className={cn(
                        "flex w-full cursor-pointer flex-col gap-1 rounded-[3px] px-3 py-2.5 text-left transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus",
                        selected
                          ? "border-2 border-accent"
                          : "border border-subtle hover:border-control hover:bg-raised/40",
                      )}
                      style={
                        selected
                          ? {
                              backgroundColor:
                                "color-mix(in srgb, var(--color-accent, #a855f7) 14%, transparent)",
                            }
                          : undefined
                      }
                    >
                      <div className="flex w-full items-center gap-2">
                        <span className="min-w-0 flex-1 truncate text-sm font-semibold text-primary">
                          {option.fileName}
                        </span>
                        <span
                          className={cn(
                            "shrink-0 rounded-[2px] border px-1.5 py-0.5 font-mono text-[10px] font-semibold tracking-wider uppercase",
                            isStaging
                              ? "border-warning/60 text-warning"
                              : "border-accent/60 text-accent",
                          )}
                          style={{
                            backgroundColor: isStaging
                              ? "color-mix(in srgb, var(--color-warning, #eab308) 12%, transparent)"
                              : "color-mix(in srgb, var(--color-accent, #a855f7) 12%, transparent)",
                          }}
                        >
                          {isStaging ? "UNSAVED" : "SAVED"}
                        </span>
                      </div>
                      <span className="font-mono text-[11px] text-muted">
                        {formatMissionDate(option.lastModified)} •{" "}
                        {formatMissionSize(option.sizeBytes)}
                      </span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          <DialogFooter className="gap-2">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="rounded-[3px] font-mono text-xs tracking-wider uppercase"
              onClick={() => closeSelectMissionDialog()}
            >
              CANCEL
            </Button>
            <Button
              type="button"
              variant="primary"
              size="sm"
              disabled={!state.selectedMission || state.isLoadingList}
              className="rounded-[3px] font-mono text-xs tracking-wider uppercase"
              onClick={() => {
                if (state.selectedMission) {
                  void resumeMissionRecording(state.selectedMission);
                }
              }}
            >
              START
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
};
