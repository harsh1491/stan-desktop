import { APP_LOGOS, type AppLogoAsset } from "virtual:app-logos";
import { useSyncExternalStore } from "react";

const STORAGE_KEY = "stan_desktop_selected_logo_v1";

export type AppLogoOption = AppLogoAsset;

export function getLogoOptions(): readonly AppLogoOption[] {
  return APP_LOGOS;
}

export function getLogoUrl(option: AppLogoOption | undefined): string {
  if (!option) {
    return `${import.meta.env.BASE_URL}logo.png`;
  }
  return `${import.meta.env.BASE_URL}logos/${encodeURIComponent(option.fileName)}`;
}

function getDefaultLogoId(): string {
  const defaultEntry = APP_LOGOS.find(
    (entry) =>
      entry.fileName.replace(/\.[^.]+$/, "").toLowerCase() === "default",
  );
  return defaultEntry?.id ?? APP_LOGOS[0]?.id ?? "";
}

function resolveValidLogoId(candidate: string | null | undefined): string {
  if (candidate && APP_LOGOS.some((entry) => entry.id === candidate)) {
    return candidate;
  }
  return getDefaultLogoId();
}

function readStoredLogoId(): string {
  try {
    const raw =
      typeof localStorage === "undefined"
        ? null
        : localStorage.getItem(STORAGE_KEY);
    return resolveValidLogoId(raw);
  } catch {
    return getDefaultLogoId();
  }
}

let selectedLogoId: string = readStoredLogoId();
const listeners = new Set<() => void>();

export function getSelectedLogoOption(): AppLogoOption | undefined {
  return APP_LOGOS.find((entry) => entry.id === selectedLogoId) ?? APP_LOGOS[0];
}

export function applyLogoFavicon(url: string): void {
  if (typeof document === "undefined") return;
  const links = document.querySelectorAll<HTMLLinkElement>(
    'link[rel="icon"], link[rel="shortcut icon"]',
  );
  for (const link of links) {
    link.href = url;
  }
}

// Apply persisted logo to the browser tab icon immediately on startup.
applyLogoFavicon(getLogoUrl(getSelectedLogoOption()));

function notify(): void {
  for (const listener of listeners) {
    listener();
  }
}

if (typeof window !== "undefined") {
  window.addEventListener("storage", (event) => {
    if (event.key !== STORAGE_KEY) return;
    const next = resolveValidLogoId(event.newValue);
    if (next === selectedLogoId) return;
    selectedLogoId = next;
    applyLogoFavicon(getLogoUrl(getSelectedLogoOption()));
    notify();
  });
}

export function setSelectedLogoId(id: string): void {
  const next = resolveValidLogoId(id);
  try {
    if (typeof localStorage !== "undefined") {
      localStorage.setItem(STORAGE_KEY, next);
    }
  } catch {
    // Ignore storage quota or private-mode errors and still update in memory.
  }
  if (next === selectedLogoId) return;
  selectedLogoId = next;
  applyLogoFavicon(getLogoUrl(getSelectedLogoOption()));
  notify();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function useSelectedLogoId(): string {
  return useSyncExternalStore(
    subscribe,
    () => selectedLogoId,
    getDefaultLogoId,
  );
}

export function useAppLogoUrl(): string {
  const id = useSelectedLogoId();
  const option = APP_LOGOS.find((entry) => entry.id === id) ?? APP_LOGOS[0];
  return getLogoUrl(option);
}
