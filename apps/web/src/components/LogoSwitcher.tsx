import {
  getLogoOptions,
  getLogoUrl,
  setSelectedLogoId,
  useSelectedLogoId,
} from "@core/branding/logoStore.ts";
import { cn } from "@core/utils/cn.ts";

/** Thumbnail selector for logos discovered in public/logos/ at build time. */
export const LogoSwitcher = () => {
  const options = getLogoOptions();
  const selectedId = useSelectedLogoId();

  if (options.length === 0) {
    return (
      <span className="text-help text-muted">
        No logo files found in public/logos/.
      </span>
    );
  }

  return (
    <div
      role="group"
      aria-label="Application logo"
      className="flex flex-wrap gap-2"
    >
      {options.map((option) => {
        const selected = option.id === selectedId;
        return (
          <button
            key={option.id}
            type="button"
            aria-pressed={selected}
            onClick={() => setSelectedLogoId(option.id)}
            className={cn(
              "flex min-w-[84px] cursor-pointer flex-col items-center gap-1.5 rounded-control border px-3 py-2 text-center transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus",
              selected
                ? "border-accent bg-raised text-primary ring-1 ring-accent/40"
                : "border-input bg-surface text-secondary hover:border-control hover:bg-raised/60 hover:text-primary",
            )}
          >
            <img
              src={getLogoUrl(option)}
              alt=""
              className="size-8 object-contain"
            />
            <span className="text-[11px] font-medium whitespace-nowrap">
              {option.label}
            </span>
          </button>
        );
      })}
    </div>
  );
};
