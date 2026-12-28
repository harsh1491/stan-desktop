import {
  openMissionOptionsDialog,
  stopMissionRecording,
  useMissionRecorderState,
} from "@core/missionRecorder/missionRecorderStore.ts";
import { cn } from "@core/utils/cn.ts";

export interface MissionRecorderNavActionProps {
  /**
   * "rail": desktop vertical rail below Settings (72px wide).
   * "tabbar": mobile bottom bar right of Settings (5th column).
   * "wide": full-width bar showing "START MISSION" / "STOP (<count>)" / "VIEW ONLY".
   */
  layout: "rail" | "tabbar" | "wide";
}

/**
 * Decoupled Start/Stop/View-Only mission recording button for the main nav.
 * Opens Dialog 1 when idle, triggers immediate STOP when recording, and shows
 * a non-clickable bordered badge when !canRecordMission.
 */
export const MissionRecorderNavAction = ({
  layout,
}: MissionRecorderNavActionProps) => {
  const { isRecording, recordedCount, canRecordMission, activeFileName } =
    useMissionRecorderState();

  const isWide = layout === "wide";
  const isRail = layout === "rail";

  const handleClick = () => {
    if (isRecording) {
      void stopMissionRecording();
      return;
    }
    openMissionOptionsDialog();
  };

  if (!canRecordMission) {
    return (
      <div
        role="status"
        aria-label="View only"
        title="View-only mode: recording disabled"
        className={cn(
          "flex select-none items-center justify-center overflow-hidden rounded-[3px] border border-subtle bg-raised/40 font-mono font-semibold whitespace-nowrap text-muted uppercase",
          isRail
            ? "mt-1 h-12 w-14 flex-col gap-1 px-1 text-[9px] tracking-wider"
            : isWide
              ? "h-10 min-w-[116px] px-3 text-[11px] tracking-widest"
              : "mx-1 my-1.5 min-h-[52px] flex-col gap-1 px-1 text-[9px] tracking-wider",
        )}
      >
        <span className="max-w-full overflow-hidden text-ellipsis whitespace-nowrap">
          {isWide ? "VIEW ONLY" : "VIEW"}
        </span>
      </div>
    );
  }

  const label = isRecording
    ? isWide
      ? `STOP (${recordedCount})`
      : "STOP"
    : isWide
      ? "START MISSION"
      : "START";

  const tooltip = isRecording
    ? `STOP (${recordedCount})${activeFileName ? ` — ${activeFileName}` : ""}`
    : "START MISSION";

  return (
    <button
      type="button"
      onClick={handleClick}
      aria-label={tooltip}
      aria-pressed={isRecording}
      title={tooltip}
      className={cn(
        "relative flex cursor-pointer items-center justify-center overflow-hidden rounded-[3px] border font-mono font-semibold whitespace-nowrap uppercase transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus",
        isRail
          ? "mt-1 h-[54px] w-14 flex-col gap-1 px-1 text-[9px] tracking-wider"
          : isWide
            ? "h-10 min-w-[138px] gap-2 px-3 text-[11px] tracking-widest"
            : "min-h-16 flex-col gap-1.5 px-1 text-[9px] tracking-wider",
        isRecording
          ? "border-danger/60 text-danger hover:border-danger"
          : "border-accent/50 text-accent hover:border-accent",
      )}
      style={{
        backgroundColor: isRecording
          ? "color-mix(in srgb, var(--color-danger, #ef4444) 16%, transparent)"
          : "color-mix(in srgb, var(--color-accent, #a855f7) 12%, transparent)",
      }}
    >
      {/* Top tactical highlight bar */}
      <span
        aria-hidden="true"
        className={cn(
          "pointer-events-none absolute inset-x-0 top-0",
          isRecording ? "h-[3px] bg-danger" : "h-[2px] bg-accent",
        )}
      />

      {/* Live count badge tucked neatly on the vertical rail when recording */}
      {isRecording && isRail ? (
        <span
          aria-hidden="true"
          className="absolute top-1 right-1 rounded-[2px] bg-danger px-1 font-mono text-[8px] leading-[12px] font-bold text-white"
        >
          {recordedCount > 999 ? "999+" : recordedCount}
        </span>
      ) : null}

      {/* Indicator dot (idle) / rounded square (recording), optional 22px ring on rail */}
      {isRail ? (
        <span
          aria-hidden="true"
          className={cn(
            "flex size-[22px] items-center justify-center rounded-full border",
            isRecording ? "border-danger/70" : "border-accent/70",
          )}
        >
          <span
            className={cn(
              "size-[9px]",
              isRecording
                ? "rounded-[2px] bg-danger"
                : "rounded-full bg-accent",
            )}
          />
        </span>
      ) : (
        <span
          aria-hidden="true"
          className={cn(
            "size-[9px] shrink-0",
            isRecording ? "rounded-[2px] bg-danger" : "rounded-full bg-accent",
          )}
        />
      )}

      <span className="max-w-full overflow-hidden text-ellipsis whitespace-nowrap">
        {label}
      </span>
    </button>
  );
};
