import { useSyncExternalStore } from "react";

export const GNSS_OPTIONS = ["GPS", "GLONASS", "NAVIC"] as const;
export type GnssSetting = (typeof GNSS_OPTIONS)[number];

export const MODULATION_OPTIONS = ["4GFSK", "GMSK", "QPSK"] as const;
export type ModulationSetting = (typeof MODULATION_OPTIONS)[number];

export interface RadioConfigState {
  readonly gnss: GnssSetting;
  readonly modulation: ModulationSetting;
}

const STORAGE_KEY = "stan_desktop_radio_config_v1";
const DEFAULT_STATE: RadioConfigState = {
  gnss: "GPS",
  modulation: "4GFSK",
};

function isGnss(value: unknown): value is GnssSetting {
  return value === "GPS" || value === "GLONASS" || value === "NAVIC";
}

function isModulation(value: unknown): value is ModulationSetting {
  return value === "4GFSK" || value === "GMSK" || value === "QPSK";
}

function readStoredConfig(): RadioConfigState {
  try {
    if (typeof localStorage === "undefined") return DEFAULT_STATE;
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return DEFAULT_STATE;
    const parsed = JSON.parse(raw) as Partial<RadioConfigState>;
    return {
      gnss: isGnss(parsed.gnss) ? parsed.gnss : DEFAULT_STATE.gnss,
      modulation: isModulation(parsed.modulation)
        ? parsed.modulation
        : DEFAULT_STATE.modulation,
    };
  } catch {
    return DEFAULT_STATE;
  }
}

let state: RadioConfigState = readStoredConfig();
const listeners = new Set<() => void>();

function saveAndEmit(next: RadioConfigState): void {
  state = next;
  try {
    if (typeof localStorage !== "undefined") {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    }
  } catch {
    // Ignore storage quota errors.
  }
  for (const listener of listeners) {
    listener();
  }
}

export function getRadioConfigState(): RadioConfigState {
  return state;
}

export function setGnssSetting(gnss: GnssSetting): void {
  if (state.gnss === gnss) return;
  saveAndEmit({ ...state, gnss });
}

export function setModulationSetting(modulation: ModulationSetting): void {
  if (state.modulation === modulation) return;
  saveAndEmit({ ...state, modulation });
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function useRadioConfigState(): RadioConfigState {
  return useSyncExternalStore(
    subscribe,
    getRadioConfigState,
    () => DEFAULT_STATE,
  );
}
