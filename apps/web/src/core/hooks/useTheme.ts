import { useCallback, useEffect, useState } from "react";
import type { ThemeName } from "@core/theme/tokens.ts";

type Theme = ThemeName | "system";
export type LookName = "tactical" | "cobalt" | "violet";

const THEME_CHANGE_EVENT = "meshtastic:theme-change";
const LOOK_CHANGE_EVENT = "stan:look-change";
const LOOK_STORAGE_KEY = "stan-look";

const getSystemTheme = (): ThemeName =>
  globalThis.matchMedia("(prefers-color-scheme: dark)").matches
    ? "dark"
    : "light";

const readStoredPreference = (): Theme => {
  const stored = localStorage.getItem("theme");
  return stored === "light" || stored === "dark" ? stored : "system";
};

const readStoredLook = (): LookName => {
  const stored = localStorage.getItem(LOOK_STORAGE_KEY);
  return stored === "tactical" || stored === "cobalt" || stored === "violet"
    ? stored
    : "tactical";
};

/** Applies stored theme and Look & Feel preset before first paint. */
export function applyStoredTheme(): void {
  const preference = readStoredPreference();
  const look = readStoredLook();
  document.documentElement.setAttribute(
    "data-theme",
    preference === "system" ? getSystemTheme() : preference,
  );
  document.documentElement.setAttribute("data-look", look);
}

export function useTheme() {
  const getStoredPreference = useCallback(readStoredPreference, []);
  const getStoredLook = useCallback(readStoredLook, []);

  const [preference, setPreference] = useState<Theme>(() =>
    typeof window !== "undefined" ? getStoredPreference() : "dark",
  );
  const [look, setLookState] = useState<LookName>(() =>
    typeof window !== "undefined" ? getStoredLook() : "tactical",
  );

  const theme = preference === "system" ? getSystemTheme() : preference;

  useEffect(() => {
    document.documentElement.setAttribute("data-theme", theme);
  }, [theme]);

  useEffect(() => {
    document.documentElement.setAttribute("data-look", look);
  }, [look]);

  useEffect(() => {
    if (preference !== "system") {
      return;
    }

    const media = globalThis.matchMedia("(prefers-color-scheme: dark)");
    const updateTheme = () => setPreference(getStoredPreference());

    media.addEventListener("change", updateTheme);
    return () => media.removeEventListener("change", updateTheme);
  }, [preference, getStoredPreference]);

  useEffect(() => {
    const syncTheme = () => setPreference(getStoredPreference());
    const syncLook = () => setLookState(getStoredLook());
    globalThis.addEventListener(THEME_CHANGE_EVENT, syncTheme);
    globalThis.addEventListener(LOOK_CHANGE_EVENT, syncLook);
    return () => {
      globalThis.removeEventListener(THEME_CHANGE_EVENT, syncTheme);
      globalThis.removeEventListener(LOOK_CHANGE_EVENT, syncLook);
    };
  }, [getStoredPreference, getStoredLook]);

  const setPreferenceValue = (newPreference: Theme) => {
    localStorage.setItem("theme", newPreference);
    setPreference(newPreference);
    globalThis.dispatchEvent(new Event(THEME_CHANGE_EVENT));
  };

  const setLookValue = (newLook: LookName) => {
    localStorage.setItem(LOOK_STORAGE_KEY, newLook);
    setLookState(newLook);
    globalThis.dispatchEvent(new Event(LOOK_CHANGE_EVENT));
  };

  return {
    theme,
    preference,
    setPreference: setPreferenceValue,
    look,
    setLook: setLookValue,
  };
}
