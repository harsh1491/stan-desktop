import { setCanRecordMission } from "@core/missionRecorder/missionRecorderStore.ts";
import { useSyncExternalStore } from "react";

export type AccessRole = "admin" | "soldier" | "view";

export interface AccessRoleOption {
  readonly id: AccessRole;
  readonly label: string;
}

export const ACCESS_ROLE_OPTIONS: readonly AccessRoleOption[] = [
  { id: "admin", label: "Admin" },
  { id: "soldier", label: "Soldier" },
  { id: "view", label: "View" },
];

const STORAGE_KEY = "stan_desktop_access_role_v1";
const HARDCODED_ID = "admin";
const HARDCODED_PASSWORD = "admin";

function isAccessRole(value: string | null): value is AccessRole {
  return value === "admin" || value === "soldier" || value === "view";
}

function readStoredRole(): AccessRole | null {
  try {
    if (typeof sessionStorage === "undefined") return null;
    const raw = sessionStorage.getItem(STORAGE_KEY);
    return isAccessRole(raw) ? raw : null;
  } catch {
    return null;
  }
}

let activeRole: AccessRole | null = readStoredRole();
setCanRecordMission(activeRole === "admin" || activeRole === "soldier");

const listeners = new Set<() => void>();

function notify(): void {
  for (const listener of listeners) {
    listener();
  }
}

export function getAccessRole(): AccessRole | null {
  return activeRole;
}

export function loginWithCredentials(
  role: AccessRole,
  loginId: string,
  password: string,
): { readonly ok: true } | { readonly ok: false; readonly error: string } {
  if (loginId.trim() !== HARDCODED_ID || password !== HARDCODED_PASSWORD) {
    return { ok: false, error: "Invalid login ID or password." };
  }
  activeRole = role;
  try {
    if (typeof sessionStorage !== "undefined") {
      sessionStorage.setItem(STORAGE_KEY, role);
    }
  } catch {
    // Keep session in memory if storage is unavailable.
  }
  setCanRecordMission(role !== "view");
  notify();
  return { ok: true };
}

export function logoutAccess(): void {
  activeRole = null;
  try {
    if (typeof sessionStorage !== "undefined") {
      sessionStorage.removeItem(STORAGE_KEY);
    }
  } catch {
    // Ignore storage removal errors.
  }
  setCanRecordMission(false);
  notify();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function useAccessRole(): AccessRole | null {
  return useSyncExternalStore(subscribe, getAccessRole, () => null);
}
