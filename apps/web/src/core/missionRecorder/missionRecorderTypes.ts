export type MissionDbSource = "STAGING" | "SAVED" | "DOWNLOADS";

export interface MissionDbOption {
  readonly fileName: string;
  readonly source: MissionDbSource;
  readonly uri: string;
  readonly sizeBytes: number;
  readonly lastModified: number;
}

export type MissionEventCategory =
  | "POSITION_APP"
  | "TELEMETRY_APP"
  | "TEXT_MESSAGE_APP"
  | "UNIT_TYPE_UPDATE";

export interface MissionEventRecord {
  readonly timestamp: number;
  readonly category: MissionEventCategory;
  readonly sourceId: string;
  readonly destinationId: string;
  readonly channel?: number;
  readonly packetId?: number;
  readonly latitude?: number;
  readonly longitude?: number;
  readonly altitude?: number;
  readonly batteryLevel?: number;
  readonly voltage?: number;
  readonly snr?: number;
  readonly rssi?: number;
  readonly payload: string;
  readonly extraFields?: Record<string, unknown>;
}

export interface MissionRecorderState {
  readonly isRecording: boolean;
  readonly recordedCount: number;
  readonly activeFileName: string;
  readonly availableMissions: readonly MissionDbOption[];
  readonly selectedMission: MissionDbOption | null;
  readonly isLoadingList: boolean;
  readonly lastSavedLocation: string;
  readonly errorMsg: string;
  readonly canRecordMission: boolean;
  readonly optionsDialogOpen: boolean;
  readonly createDialogOpen: boolean;
  readonly selectDialogOpen: boolean;
  readonly savedToastSeq: number;
  readonly errorToastSeq: number;
  readonly noticeMsg: string;
  readonly noticeSeq: number;
}

export interface SanitizedMissionName {
  readonly valid: boolean;
  readonly baseName: string;
  readonly fileName: string;
}
