import { useSyncExternalStore } from "react";

export type UnitTypeId = "soldier" | "tank" | "drone" | "heli";

export interface UnitTypeOption {
  readonly id: UnitTypeId;
  readonly label: string;
  readonly code: string;
  readonly fileName: string;
}

export const UNIT_TYPE_OPTIONS: readonly UnitTypeOption[] = [
  { id: "soldier", label: "Soldier", code: "S", fileName: "soldier.png" },
  { id: "tank", label: "Tank", code: "T", fileName: "tank.png" },
  { id: "drone", label: "Drone", code: "D", fileName: "drone.png" },
  { id: "heli", label: "Heli", code: "H", fileName: "heli.png" },
];

const STORAGE_KEY = "stan_desktop_unit_type_v1";

function isUnitTypeId(value: string | null): value is UnitTypeId {
  return (
    value === "soldier" ||
    value === "tank" ||
    value === "drone" ||
    value === "heli"
  );
}

function readStoredUnitType(): UnitTypeId {
  try {
    if (typeof sessionStorage === "undefined") return "soldier";
    const raw = sessionStorage.getItem(STORAGE_KEY);
    return isUnitTypeId(raw) ? raw : "soldier";
  } catch {
    return "soldier";
  }
}

let selectedUnitType: UnitTypeId = readStoredUnitType();
const listeners = new Set<() => void>();

function notify(): void {
  for (const listener of listeners) {
    listener();
  }
}

export function getUnitTypeOption(id: UnitTypeId): UnitTypeOption {
  return (
    UNIT_TYPE_OPTIONS.find((item) => item.id === id) ?? UNIT_TYPE_OPTIONS[0]!
  );
}

export function getUnitTypeUrl(id: UnitTypeId): string {
  const option = getUnitTypeOption(id);
  return `${import.meta.env.BASE_URL}${option.fileName}`;
}

export function getSelectedUnitType(): UnitTypeId {
  return selectedUnitType;
}

export function setSelectedUnitType(next: UnitTypeId): void {
  selectedUnitType = next;
  try {
    if (typeof sessionStorage !== "undefined") {
      sessionStorage.setItem(STORAGE_KEY, next);
    }
  } catch {
    // Keep selection in memory if storage is unavailable.
  }
  notify();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function useSelectedUnitType(): UnitTypeId {
  return useSyncExternalStore(
    subscribe,
    getSelectedUnitType,
    () => "soldier" as UnitTypeId,
  );
}
