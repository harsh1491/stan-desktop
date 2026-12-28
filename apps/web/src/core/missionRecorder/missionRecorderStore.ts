import { useSyncExternalStore } from "react";
import { missionRecorderDb } from "./missionRecorderDb.ts";
import type {
  MissionDbOption,
  MissionEventRecord,
  MissionRecorderState,
} from "./missionRecorderTypes.ts";
import {
  INVALID_MISSION_NAME_ERROR,
  isSameMissionOption,
  sanitizeMissionName,
} from "./missionRecorderUtils.ts";

const VIEW_ONLY_ERROR = "View-only mode: recording disabled.";

let state: MissionRecorderState = {
  isRecording: false,
  recordedCount: 0,
  activeFileName: "",
  availableMissions: [],
  selectedMission: null,
  isLoadingList: false,
  lastSavedLocation: "",
  errorMsg: "",
  canRecordMission: true,
  optionsDialogOpen: false,
  createDialogOpen: false,
  selectDialogOpen: false,
  savedToastSeq: 0,
  errorToastSeq: 0,
  noticeMsg: "",
  noticeSeq: 0,
};

let commandBusy = false;
let refreshSeq = 0;
let beforeUnloadAttached = false;
const listeners = new Set<() => void>();

function handleBeforeUnload(event: BeforeUnloadEvent): void {
  if (!state.isRecording) return;
  event.preventDefault();
  event.returnValue = "";
}

function syncBeforeUnload(): void {
  if (typeof globalThis.addEventListener !== "function") return;
  if (state.isRecording && !beforeUnloadAttached) {
    globalThis.addEventListener("beforeunload", handleBeforeUnload);
    beforeUnloadAttached = true;
  } else if (!state.isRecording && beforeUnloadAttached) {
    globalThis.removeEventListener("beforeunload", handleBeforeUnload);
    beforeUnloadAttached = false;
  }
}

function emit(patch: Partial<MissionRecorderState>): void {
  state = { ...state, ...patch };
  syncBeforeUnload();
  for (const listener of listeners) {
    listener();
  }
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function getMissionRecorderState(): MissionRecorderState {
  return state;
}

export function useMissionRecorderState(): MissionRecorderState {
  return useSyncExternalStore(
    subscribe,
    getMissionRecorderState,
    getMissionRecorderState,
  );
}

function emitError(message: string): void {
  emit({
    errorMsg: message,
    errorToastSeq: state.errorToastSeq + 1,
    isLoadingList: false,
  });
}

function emitNotice(message: string): void {
  emit({
    noticeMsg: message,
    noticeSeq: state.noticeSeq + 1,
  });
}

function ensureCanStartOrList(): boolean {
  if (!state.canRecordMission) {
    emitNotice(VIEW_ONLY_ERROR);
    return false;
  }
  return true;
}

/**
 * RBAC hook point. Flips live access: when downgraded to false, all dialogs
 * close immediately and loading stops, while STOP() stays enabled so an active
 * recording can be safely flushed and saved.
 */
export function setCanRecordMission(canRecord: boolean): void {
  if (state.canRecordMission === canRecord) return;
  if (!canRecord) {
    emit({
      canRecordMission: false,
      optionsDialogOpen: false,
      createDialogOpen: false,
      selectDialogOpen: false,
      isLoadingList: false,
    });
    return;
  }
  emit({ canRecordMission: true });
}

export function openMissionOptionsDialog(): void {
  if (state.isRecording) {
    void stopMissionRecording();
    return;
  }
  if (!ensureCanStartOrList()) return;
  emit({
    optionsDialogOpen: true,
    createDialogOpen: false,
    selectDialogOpen: false,
    errorMsg: "",
  });
}

export function closeMissionOptionsDialog(): void {
  emit({ optionsDialogOpen: false });
}

export function openCreateMissionDialog(): void {
  if (!ensureCanStartOrList()) return;
  emit({
    optionsDialogOpen: false,
    createDialogOpen: true,
    selectDialogOpen: false,
    errorMsg: "",
  });
}

export function closeCreateMissionDialog(): void {
  emit({ createDialogOpen: false, errorMsg: "" });
}

export function openSelectMissionDialog(): void {
  if (!ensureCanStartOrList()) return;
  emit({
    optionsDialogOpen: false,
    createDialogOpen: false,
    selectDialogOpen: true,
    selectedMission: null,
    isLoadingList: true,
    errorMsg: "",
  });
  void refreshMissionList();
}

export function closeSelectMissionDialog(): void {
  refreshSeq += 1;
  emit({
    selectDialogOpen: false,
    isLoadingList: false,
  });
}

export function selectMissionOption(option: MissionDbOption | null): void {
  emit({ selectedMission: option });
}

export function clearMissionError(): void {
  if (state.errorMsg === "") return;
  emit({ errorMsg: "" });
}

/** CREATE(dbName) */
export async function createMissionRecording(
  rawDbName: string,
): Promise<boolean> {
  if (!ensureCanStartOrList()) return false;

  const sanitized = sanitizeMissionName(rawDbName);
  if (!sanitized.valid) {
    emit({ errorMsg: INVALID_MISSION_NAME_ERROR });
    return false;
  }

  if (commandBusy) return false;
  commandBusy = true;
  try {
    const created = await missionRecorderDb.create(sanitized.fileName);
    emit({
      isRecording: true,
      recordedCount: created.count,
      activeFileName: created.fileName,
      createDialogOpen: false,
      optionsDialogOpen: false,
      selectDialogOpen: false,
      errorMsg: "",
    });
    return true;
  } catch (err) {
    const message =
      err instanceof Error ? err.message : "Failed to create mission database.";
    emitError(message);
    return false;
  } finally {
    commandBusy = false;
  }
}

/** REFRESH_LIST() */
export async function refreshMissionList(): Promise<void> {
  if (!ensureCanStartOrList()) return;
  const seq = ++refreshSeq;
  emit({ isLoadingList: true, errorMsg: "" });

  try {
    const missions = await missionRecorderDb.listMissions();
    if (seq !== refreshSeq) return;

    const stillPresent =
      state.selectedMission &&
      missions.some((m) => isSameMissionOption(m, state.selectedMission))
        ? state.selectedMission
        : null;

    emit({
      availableMissions: missions,
      selectedMission: stillPresent,
      isLoadingList: false,
    });
  } catch (err) {
    if (seq !== refreshSeq) return;
    const message =
      err instanceof Error ? err.message : "Failed to list mission databases.";
    emitError(message);
  }
}

/** Imports an existing local .db file into OPFS and refreshes Dialog 3. */
export async function importMissionDbFile(file: File): Promise<void> {
  if (!ensureCanStartOrList()) return;
  emit({ isLoadingList: true, errorMsg: "" });
  try {
    const imported = await missionRecorderDb.importExternalDb(file);
    const missions = await missionRecorderDb.listMissions();
    const matched =
      missions.find((m) => isSameMissionOption(m, imported)) ?? imported;
    emit({
      availableMissions: missions,
      selectedMission: matched,
      isLoadingList: false,
    });
    emitNotice(`Imported ${matched.fileName}`);
  } catch (err) {
    const message =
      err instanceof Error ? err.message : "Failed to import .db file.";
    emitError(message);
  }
}

/** RESUME(fileName, source, uri) */
export async function resumeMissionRecording(
  option: MissionDbOption,
): Promise<boolean> {
  if (!ensureCanStartOrList()) return false;
  if (commandBusy) return false;
  commandBusy = true;

  try {
    const opened = await missionRecorderDb.resume(option);
    emit({
      isRecording: true,
      recordedCount: opened.count,
      activeFileName: opened.fileName,
      selectDialogOpen: false,
      optionsDialogOpen: false,
      createDialogOpen: false,
      isLoadingList: false,
      errorMsg: "",
    });
    return true;
  } catch (err) {
    const message =
      err instanceof Error
        ? err.message
        : `Failed to resume "${option.fileName}".`;
    emitError(message);
    return false;
  } finally {
    commandBusy = false;
  }
}

/** STOP() — intentionally permitted even if RBAC downgraded mid-recording. */
export async function stopMissionRecording(): Promise<boolean> {
  if (!state.isRecording || commandBusy) return false;
  commandBusy = true;

  try {
    const result = await missionRecorderDb.stopAndSave();
    emit({
      isRecording: false,
      activeFileName: "",
      lastSavedLocation: result.savedLocation,
      savedToastSeq: state.savedToastSeq + 1,
      errorMsg: "",
    });
    return true;
  } catch (err) {
    const message =
      err instanceof Error ? err.message : "Failed to stop and save mission.";
    emitError(message);
    return false;
  } finally {
    commandBusy = false;
  }
}

/** Persists one event row strictly while recording is active. */
export function recordMissionEvent(event: MissionEventRecord): void {
  if (!state.isRecording) return;

  void missionRecorderDb
    .appendEvent(event)
    .then((wrote) => {
      if (wrote && state.isRecording) {
        emit({ recordedCount: state.recordedCount + 1 });
      }
    })
    .catch((err: unknown) => {
      const message =
        err instanceof Error ? err.message : "Failed to write mission event.";
      emitError(message);
    });
}

/** Helper ready for unit role / type updates (UT:<nodeId>,<code>). */
export function logUnitTypeUpdate(
  nodeId: string,
  unitRole: string,
  unitCode: string,
): void {
  recordMissionEvent({
    timestamp: Date.now(),
    category: "UNIT_TYPE_UPDATE",
    sourceId: nodeId,
    destinationId: "BROADCAST",
    payload: `UT:${nodeId},${unitCode}`,
    extraFields: {
      unit_role: unitRole,
      unit_code: unitCode,
    },
  });
}
