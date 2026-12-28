import type {
  MissionDbOption,
  SanitizedMissionName,
} from "./missionRecorderTypes.ts";

export const INVALID_MISSION_NAME_ERROR =
  "Enter a valid name using letters, numbers, - or _.";

/**
 * Sanitizes a user-entered mission database name:
 * 1. Trim whitespace
 * 2. Strip trailing .db (case-insensitive), then trim again
 * 3. Replace characters outside [A-Za-z0-9_\- ] with _
 * 4. Replace whitespace runs with _
 * 5. Collapse consecutive _ into a single _
 * 6. Trim leading/trailing _
 * 7. Reject if blank, otherwise append .db
 */
export function sanitizeMissionName(raw: string): SanitizedMissionName {
  let name = raw.trim();
  name = name.replace(/\.db$/i, "").trim();
  name = name.replace(/[^A-Za-z0-9_\- ]/g, "_");
  name = name.replace(/\s+/g, "_");
  name = name.replace(/_+/g, "_");
  name = name.replace(/^_+|_+$/g, "");

  if (name.length === 0) {
    return { valid: false, baseName: "", fileName: "" };
  }
  return { valid: true, baseName: name, fileName: `${name}.db` };
}

const MONTH_ABBR = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
] as const;

/** Formats epoch ms as "dd MMM yyyy, HH:mm" or "Unknown time" if <= 0. */
export function formatMissionDate(timestampMs: number): string {
  if (!Number.isFinite(timestampMs) || timestampMs <= 0) {
    return "Unknown time";
  }
  const date = new Date(timestampMs);
  if (Number.isNaN(date.getTime())) {
    return "Unknown time";
  }
  const dd = String(date.getDate()).padStart(2, "0");
  const mmm = MONTH_ABBR[date.getMonth()] ?? "Jan";
  const yyyy = date.getFullYear();
  const hh = String(date.getHours()).padStart(2, "0");
  const mm = String(date.getMinutes()).padStart(2, "0");
  return `${dd} ${mmm} ${yyyy}, ${hh}:${mm}`;
}

/** Formats bytes as "<n> B", "<n.n> KB", or "<n.nn> MB". */
export function formatMissionSize(sizeBytes: number): string {
  const bytes = Number.isFinite(sizeBytes) && sizeBytes > 0 ? sizeBytes : 0;
  if (bytes < 1024) {
    return `${Math.round(bytes)} B`;
  }
  if (bytes < 1024 * 1024) {
    return `${(bytes / 1024).toFixed(1)} KB`;
  }
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function missionOptionKey(option: MissionDbOption): string {
  return `${option.source}:${option.fileName}:${option.uri}`;
}

export function isSameMissionOption(
  a: MissionDbOption | null | undefined,
  b: MissionDbOption | null | undefined,
): boolean {
  if (!a || !b) return false;
  return a.fileName === b.fileName && a.source === b.source && a.uri === b.uri;
}

const SQLITE_HEADER_BYTES = [
  0x53, 0x51, 0x4c, 0x69, 0x74, 0x65, 0x20, 0x66, 0x6f, 0x72, 0x6d, 0x61, 0x74,
  0x20, 0x33, 0x00,
] as const;

/** Validates the 16-byte "SQLite format 3\0" header and minimum file size. */
export function isValidSqliteBytes(bytes: Uint8Array): boolean {
  if (bytes.byteLength < 100) {
    return false;
  }
  for (let i = 0; i < SQLITE_HEADER_BYTES.length; i++) {
    if (bytes[i] !== SQLITE_HEADER_BYTES[i]) {
      return false;
    }
  }
  return true;
}
