import { cn } from "@core/utils/cn.ts";
import { Trash2Icon } from "lucide-react";

export type ZoneToolMode = "idle" | "draw" | "delete";

export interface ZoneControlsProps {
  mode: ZoneToolMode;
  onToggleDraw: () => void;
  onToggleDelete: () => void;
  className?: string;
}

const baseButtonClass =
  "flex size-12 cursor-pointer items-center justify-center rounded-full border shadow-floating transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus";

/** Bottom-left tactical zone buttons: Delete (top) and Make Zone (bottom). */
export const ZoneControls = ({
  mode,
  onToggleDraw,
  onToggleDelete,
  className,
}: ZoneControlsProps) => {
  const deleting = mode === "delete";
  const drawing = mode === "draw";

  return (
    <fieldset
      className={cn(
        "m-0 flex min-w-0 flex-col gap-2.5 border-0 p-0",
        className,
      )}
    >
      <legend className="sr-only">Zone controls</legend>
      <button
        type="button"
        aria-label={deleting ? "Cancel delete zone mode" : "Delete zone"}
        aria-pressed={deleting}
        title={
          deleting
            ? "Tap your zone to delete (tap again to cancel)"
            : "Delete zone"
        }
        onClick={onToggleDelete}
        className={cn(
          baseButtonClass,
          deleting
            ? "border-danger bg-danger text-white ring-2 ring-danger/40"
            : "border-input bg-surface text-danger hover:bg-raised",
        )}
      >
        <Trash2Icon className="size-5" aria-hidden="true" />
      </button>

      <button
        type="button"
        aria-label={drawing ? "Cancel make zone mode" : "Make zone"}
        aria-pressed={drawing}
        title={
          drawing
            ? "Drag on map to draw a zone (tap again to cancel)"
            : "Make zone"
        }
        onClick={onToggleDraw}
        className={cn(
          baseButtonClass,
          drawing
            ? "border-[#22c55e] bg-[#22c55e]/20 ring-2 ring-[#22c55e]/60"
            : "border-input bg-surface hover:bg-raised",
        )}
      >
        <span
          aria-hidden="true"
          className="size-4 rounded-full bg-[#22c55e] shadow-sm"
        />
      </button>
    </fieldset>
  );
};
