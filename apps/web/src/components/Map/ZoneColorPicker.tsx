import { Button } from "@components/UI/Button.tsx";
import {
  formatRadius,
  ZONE_COLOR_CODES,
  ZONE_STYLES,
  type ZoneColorCode,
} from "@core/map/tacticalZones.ts";
import { XIcon } from "lucide-react";

export interface ZoneColorPickerProps {
  radiusMeters: number;
  sending?: boolean;
  onSelect: (color: ZoneColorCode) => void;
  onCancel: () => void;
}

export const ZoneColorPicker = ({
  radiusMeters,
  sending = false,
  onSelect,
  onCancel,
}: ZoneColorPickerProps) => (
  <div
    role="dialog"
    aria-label="Choose zone color"
    className="flex flex-col gap-2.5 rounded-panel border border-control bg-surface/95 p-3 text-primary shadow-dialog backdrop-blur-sm"
  >
    <div className="flex items-center justify-between gap-4">
      <div className="flex flex-col">
        <span className="text-xs font-semibold text-primary">
          Select zone color
        </span>
        <span className="text-[11px] text-muted">
          Radius: {formatRadius(radiusMeters)}
        </span>
      </div>
      <Button
        variant="ghost"
        size="sm"
        aria-label="Cancel zone"
        disabled={sending}
        onClick={onCancel}
        icon={<XIcon className="size-4" aria-hidden="true" />}
      >
        Cancel
      </Button>
    </div>

    <div className="grid grid-cols-3 gap-2">
      {ZONE_COLOR_CODES.map((code) => {
        const style = ZONE_STYLES[code];
        return (
          <button
            key={code}
            type="button"
            disabled={sending}
            onClick={() => onSelect(code)}
            className="flex min-h-[44px] min-w-[78px] cursor-pointer items-center justify-center gap-2 rounded-control border border-input bg-app/70 px-3 text-xs font-semibold text-primary transition-colors hover:border-accent hover:bg-raised disabled:cursor-not-allowed disabled:opacity-50"
          >
            <span
              aria-hidden="true"
              className="size-4 shrink-0 rounded-full border border-white/40 shadow-sm"
              style={{ backgroundColor: style.fill }}
            />
            <span>{style.label}</span>
          </button>
        );
      })}
    </div>
  </div>
);
