import { type LookName, useTheme } from "@core/hooks/useTheme.ts";
import { cn } from "@core/utils/cn.ts";
import { CheckIcon } from "lucide-react";

interface LookOption {
  readonly id: LookName;
  readonly label: string;
  readonly swatch: string;
}

const LOOK_OPTIONS: ReadonlyArray<LookOption> = [
  { id: "tactical", label: "Tactical Amber", swatch: "#f59e0b" },
  { id: "cobalt", label: "Steel Cobalt", swatch: "#2563eb" },
  { id: "violet", label: "STAN Violet", swatch: "#8826A4" },
];

export function LookSwitcher() {
  const { look, setLook } = useTheme();

  return (
    <div
      role="radiogroup"
      aria-label="Look and feel"
      className="flex flex-wrap items-center gap-2"
    >
      {LOOK_OPTIONS.map((option) => {
        const selected = look === option.id;
        return (
          <button
            key={option.id}
            type="button"
            role="radio"
            aria-checked={selected}
            onClick={() => setLook(option.id)}
            className={cn(
              "inline-flex cursor-pointer items-center gap-2 rounded-control border px-3 py-1.5 text-meta font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus",
              selected
                ? "border-accent-tint bg-accent-tint text-on-accent-tint"
                : "border-control bg-surface text-secondary hover:bg-raised hover:text-primary",
            )}
          >
            <span
              aria-hidden="true"
              className="size-3 shrink-0 rounded-full border border-black/20"
              style={{ backgroundColor: option.swatch }}
            />
            <span>{option.label}</span>
            {selected ? <CheckIcon className="size-3.5 text-accent" /> : null}
          </button>
        );
      })}
    </div>
  );
}
