import {
  SettingsGroup,
  SettingsRow,
  SettingsSections,
} from "@components/PageComponents/SettingsPages/SettingsSection.tsx";
import { useToast } from "@core/hooks/useToast.ts";
import {
  GNSS_OPTIONS,
  type GnssSetting,
  MODULATION_OPTIONS,
  type ModulationSetting,
  setGnssSetting,
  setModulationSetting,
  useRadioConfigState,
} from "@core/settings/radioConfigStore.ts";

/**
 * Radio Configuration (Admin only).
 * GNSS Settings (GPS / GLONASS / NAVIC) and Modulation (4GFSK / GMSK / QPSK).
 */
export const RadioConfiguration = () => {
  const { gnss, modulation } = useRadioConfigState();
  const { toast } = useToast();

  return (
    <SettingsSections>
      <SettingsGroup
        title="Radio Configuration"
        description="Select GNSS constellation and RF modulation settings."
      >
        <SettingsRow
          label="GNSS Settings"
          description="Satellite positioning system"
        >
          <select
            aria-label="GNSS Settings"
            value={gnss}
            onChange={(event) => {
              const next = event.target.value as GnssSetting;
              setGnssSetting(next);
              toast({ title: `GNSS set to ${next}` });
            }}
            className="h-10 min-w-[160px] cursor-pointer rounded-control border border-input bg-app px-3 text-sm font-medium text-primary focus:border-accent focus:outline-none"
          >
            {GNSS_OPTIONS.map((option) => (
              <option
                key={option}
                value={option}
                className="bg-surface text-primary"
              >
                {option}
              </option>
            ))}
          </select>
        </SettingsRow>

        <SettingsRow label="Modulation" description="Radio modulation scheme">
          <select
            aria-label="Modulation"
            value={modulation}
            onChange={(event) => {
              const next = event.target.value as ModulationSetting;
              setModulationSetting(next);
              toast({ title: `Modulation set to ${next}` });
            }}
            className="h-10 min-w-[160px] cursor-pointer rounded-control border border-input bg-app px-3 text-sm font-medium text-primary focus:border-accent focus:outline-none"
          >
            {MODULATION_OPTIONS.map((option) => (
              <option
                key={option}
                value={option}
                className="bg-surface text-primary"
              >
                {option}
              </option>
            ))}
          </select>
        </SettingsRow>
      </SettingsGroup>
    </SettingsSections>
  );
};
