import {
  SettingsGroup,
  SettingsSections,
} from "@components/PageComponents/SettingsPages/SettingsSection.tsx";
import { Button } from "@components/UI/Button.tsx";
import { useToast } from "@core/hooks/useToast.ts";
import {
  getUnitTypeOption,
  getUnitTypeUrl,
  setSelectedUnitType,
  UNIT_TYPE_OPTIONS,
  type UnitTypeId,
  useSelectedUnitType,
} from "@core/map/unitTypeStore.ts";
import { cn } from "@core/utils/cn.ts";
import { useEffect, useState } from "react";

/**
 * Battlefield Config (Admin + Soldier).
 * Defaults to Soldier when the app is freshly opened (sessionStorage-backed).
 */
export const BattlefieldConfig = () => {
  const savedUnitType = useSelectedUnitType();
  const [draftType, setDraftType] = useState<UnitTypeId>(savedUnitType);
  const [brokenImages, setBrokenImages] = useState<Record<string, boolean>>({});
  const { toast } = useToast();

  useEffect(() => {
    setDraftType(savedUnitType);
  }, [savedUnitType]);

  const dirty = draftType !== savedUnitType;

  const handleSave = () => {
    const option = getUnitTypeOption(draftType);
    setSelectedUnitType(draftType);
    toast({ title: `Unit type saved: ${option.label}` });
  };

  return (
    <SettingsSections>
      <SettingsGroup
        title="Unit Type"
        description="Select the marker shown for this device on the map. Resets to Soldier when the app is closed."
      >
        <div className="flex flex-col gap-4 p-4">
          <div
            role="radiogroup"
            aria-label="Unit Type"
            className="grid grid-cols-2 gap-3 sm:grid-cols-4"
          >
            {UNIT_TYPE_OPTIONS.map((option) => {
              const selected = draftType === option.id;
              const isSaved = savedUnitType === option.id;
              const imgFailed = brokenImages[option.id] === true;
              return (
                <button
                  key={option.id}
                  type="button"
                  role="radio"
                  aria-checked={selected}
                  onClick={() => setDraftType(option.id)}
                  className={cn(
                    "relative flex cursor-pointer flex-col items-center justify-center gap-2 rounded-panel border px-3 py-4 text-center transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus",
                    selected
                      ? "border-2 border-accent bg-raised text-primary"
                      : "border-input bg-surface text-secondary hover:border-control hover:bg-raised/60 hover:text-primary",
                  )}
                  style={
                    selected
                      ? {
                          backgroundColor:
                            "color-mix(in srgb, var(--color-accent, #a855f7) 12%, transparent)",
                        }
                      : undefined
                  }
                >
                  {isSaved ? (
                    <span className="absolute top-1.5 right-1.5 rounded-[3px] border border-accent/60 px-1.5 py-0.5 font-mono text-[9px] font-semibold tracking-wider text-accent uppercase">
                      Active
                    </span>
                  ) : null}
                  <div className="flex size-12 items-center justify-center rounded-full border border-subtle bg-white p-1.5 shadow-sm">
                    {imgFailed ? (
                      <span className="font-mono text-base font-bold text-black">
                        {option.code}
                      </span>
                    ) : (
                      <img
                        src={getUnitTypeUrl(option.id)}
                        alt={option.label}
                        draggable={false}
                        className="size-full object-contain select-none"
                        onError={() =>
                          setBrokenImages((prev) => ({
                            ...prev,
                            [option.id]: true,
                          }))
                        }
                      />
                    )}
                  </div>
                  <span className="text-sm font-semibold">{option.label}</span>
                  {imgFailed ? (
                    <span className="font-mono text-[10px] text-muted">
                      Add {option.fileName}
                    </span>
                  ) : null}
                </button>
              );
            })}
          </div>

          <div className="flex items-center justify-between gap-3 border-t border-subtle pt-3">
            <span className="text-help text-muted">
              Current marker: {getUnitTypeOption(savedUnitType).label}
              {dirty
                ? ` → ${getUnitTypeOption(draftType).label} (unsaved)`
                : ""}
            </span>
            <Button
              type="button"
              variant="primary"
              size="sm"
              onClick={handleSave}
            >
              Save
            </Button>
          </div>
        </div>
      </SettingsGroup>
    </SettingsSections>
  );
};
