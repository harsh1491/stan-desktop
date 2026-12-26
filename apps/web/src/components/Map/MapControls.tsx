import { IconButton } from "@components/UI/IconButton.tsx";
import { cn } from "@core/utils/cn.ts";
import {
  LocateFixedIcon,
  MinusIcon,
  PlusIcon,
  RotateCwIcon,
} from "lucide-react";
import { useTranslation } from "react-i18next";

export interface MapControlsProps {
  /** Legacy center-on-device handler (kept for compatibility). */
  onCenter?: () => void;
  /** Locate the user's browser/phone GPS position. */
  onLocate?: () => void;
  locating?: boolean;
  onZoomIn: () => void;
  onZoomOut: () => void;
  className?: string;
}

const controlClass =
  "border border-input bg-surface text-primary shadow-floating hover:bg-raised";

/** Zoom buttons (+, -) with My Location directly underneath, 44px for touch. */
export const MapControls = ({
  onCenter,
  onLocate,
  locating = false,
  onZoomIn,
  onZoomOut,
  className,
}: MapControlsProps) => {
  const { t } = useTranslation("map");
  const handleLocate = onLocate ?? onCenter;

  return (
    <fieldset
      className={cn(
        "m-0 flex min-w-0 flex-col gap-1.5 border-0 p-0",
        className,
      )}
    >
      <legend className="sr-only">{t("controls.label")}</legend>
      <IconButton
        aria-label={t("controls.zoomIn")}
        size="touch"
        className={controlClass}
        icon={<PlusIcon className="size-5" />}
        onClick={onZoomIn}
      />
      <IconButton
        aria-label={t("controls.zoomOut")}
        size="touch"
        className={controlClass}
        icon={<MinusIcon className="size-5" />}
        onClick={onZoomOut}
      />
      {handleLocate ? (
        <IconButton
          aria-label="My location"
          title="My location"
          size="touch"
          disabled={locating}
          className={cn(controlClass, "text-accent")}
          icon={
            locating ? (
              <RotateCwIcon className="size-5 animate-spin" />
            ) : (
              <LocateFixedIcon className="size-5" />
            )
          }
          onClick={handleLocate}
        />
      ) : null}
    </fieldset>
  );
};
