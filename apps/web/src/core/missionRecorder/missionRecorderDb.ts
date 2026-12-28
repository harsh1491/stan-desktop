import { get as idbGet, set as idbSet } from "idb-keyval";
import { SQLocal } from "sqlocal";
import type {
  MissionDbOption,
  MissionDbSource,
  MissionEventRecord,
} from "./missionRecorderTypes.ts";
import {
  isValidSqliteBytes,
  sanitizeMissionName,
} from "./missionRecorderUtils.ts";

const OPFS_PREFIX = "stan_mission__";
const META_KEY = "stan_mission_recorder_index_v1";

interface StoredMissionMeta {
  readonly fileName: string;
  readonly opfsName: string;
  readonly source: MissionDbSource;
  readonly sizeBytes: number;
  readonly lastModified: number;
  readonly lastSavedLocation?: string;
}

interface SaveFilePickerHandle {
  readonly name: string;
  createWritable: () => Promise<{
    write: (data: Blob) => Promise<void>;
    close: () => Promise<void>;
  }>;
}

type WindowWithSavePicker = Window & {
  showSaveFilePicker?: (options?: {
    suggestedName?: string;
    types?: Array<{
      description: string;
      accept: Record<string, string[]>;
    }>;
  }) => Promise<SaveFilePickerHandle>;
};

export interface StopSaveResult {
  readonly savedLocation: string;
  readonly source: MissionDbSource;
  readonly exported: boolean;
  readonly cancelled: boolean;
}

function opfsNameFor(fileName: string): string {
  return `${OPFS_PREFIX}${fileName}`;
}

function uriFor(opfsName: string): string {
  return `opfs://${opfsName}`;
}

async function readMetaMap(): Promise<Record<string, StoredMissionMeta>> {
  try {
    const raw = await idbGet<Record<string, StoredMissionMeta>>(META_KEY);
    return raw && typeof raw === "object" ? { ...raw } : {};
  } catch {
    return {};
  }
}

async function writeMetaMap(
  map: Record<string, StoredMissionMeta>,
): Promise<void> {
  try {
    await idbSet(META_KEY, map);
  } catch {
    // Non-fatal: OPFS directory scanning still discovers staged .db files.
  }
}

async function getOpfsRoot(): Promise<FileSystemDirectoryHandle | null> {
  try {
    if (
      typeof navigator === "undefined" ||
      !navigator.storage ||
      typeof navigator.storage.getDirectory !== "function"
    ) {
      return null;
    }
    return await navigator.storage.getDirectory();
  } catch {
    return null;
  }
}

async function listOpfsMissionFiles(): Promise<
  Array<{
    fileName: string;
    opfsName: string;
    sizeBytes: number;
    lastModified: number;
  }>
> {
  const root = await getOpfsRoot();
  if (!root) return [];

  const found: Array<{
    fileName: string;
    opfsName: string;
    sizeBytes: number;
    lastModified: number;
  }> = [];

  try {
    const iter = (
      root as unknown as {
        entries: () => AsyncIterable<[string, FileSystemHandle]>;
      }
    ).entries();

    for await (const [entryName, handle] of iter) {
      if (
        handle.kind !== "file" ||
        !entryName.startsWith(OPFS_PREFIX) ||
        !entryName.endsWith(".db")
      ) {
        continue;
      }
      try {
        const file = await (handle as FileSystemFileHandle).getFile();
        found.push({
          fileName: entryName.slice(OPFS_PREFIX.length),
          opfsName: entryName,
          sizeBytes: file.size,
          lastModified: file.lastModified || Date.now(),
        });
      } catch {
        // Ignore entries temporarily locked by another tab.
      }
    }
  } catch {
    return [];
  }

  return found;
}

async function applySchema(client: SQLocal, fileName: string): Promise<void> {
  await client.sql`
    CREATE TABLE IF NOT EXISTS mission_meta (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    )
  `;
  await client.sql`
    CREATE TABLE IF NOT EXISTS mission_events (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      timestamp INTEGER NOT NULL,
      category TEXT NOT NULL,
      source_id TEXT NOT NULL,
      destination_id TEXT NOT NULL,
      channel INTEGER,
      packet_id INTEGER,
      latitude REAL,
      longitude REAL,
      altitude REAL,
      battery_level INTEGER,
      voltage REAL,
      snr REAL,
      rssi INTEGER,
      payload TEXT NOT NULL,
      extra_fields TEXT
    )
  `;
  await client.sql`
    CREATE INDEX IF NOT EXISTS idx_mission_events_timestamp
    ON mission_events(timestamp)
  `;
  await client.sql`
    CREATE INDEX IF NOT EXISTS idx_mission_events_category
    ON mission_events(category)
  `;
  const now = String(Date.now());
  await client.sql`
    INSERT OR IGNORE INTO mission_meta (key, value) VALUES ('schema_version', '1')
  `;
  await client.sql`
    INSERT OR IGNORE INTO mission_meta (key, value) VALUES ('created_at', ${now})
  `;
  await client.sql`
    INSERT OR REPLACE INTO mission_meta (key, value) VALUES ('file_name', ${fileName})
  `;
  await client.sql`
    INSERT OR REPLACE INTO mission_meta (key, value) VALUES ('updated_at', ${now})
  `;
}

function serializeExtra(extra?: Record<string, unknown>): string | null {
  if (!extra) return null;
  try {
    return JSON.stringify(extra, (_key, value: unknown) =>
      typeof value === "bigint" ? value.toString() : value,
    );
  } catch {
    return null;
  }
}

function triggerBlobDownload(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = fileName;
  anchor.style.display = "none";
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  globalThis.setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

class MissionRecorderDbAdapter {
  private client: SQLocal | null = null;
  private activeFileName = "";
  private activeOpfsName = "";
  private activeSource: MissionDbSource = "STAGING";
  private writeChain: Promise<void> = Promise.resolve();

  private enqueue<T>(work: () => Promise<T>): Promise<T> {
    const next = this.writeChain.then(work, work);
    this.writeChain = next.then(
      () => undefined,
      () => undefined,
    );
    return next;
  }

  private async closeCurrent(): Promise<void> {
    const existing = this.client;
    this.client = null;
    this.activeFileName = "";
    this.activeOpfsName = "";
    this.activeSource = "STAGING";
    if (existing) {
      try {
        await existing.destroy();
      } catch {
        // Ignore teardown errors on already-closed workers.
      }
    }
  }

  private async uniqueFileName(desiredFileName: string): Promise<string> {
    const existing = new Set<string>();
    const meta = await readMetaMap();
    for (const item of Object.values(meta)) {
      existing.add(item.fileName.toLowerCase());
    }
    for (const item of await listOpfsMissionFiles()) {
      existing.add(item.fileName.toLowerCase());
    }
    if (!existing.has(desiredFileName.toLowerCase())) {
      return desiredFileName;
    }
    const base = desiredFileName.replace(/\.db$/i, "");
    for (let i = 2; i < 1000; i++) {
      const candidate = `${base}_${i}.db`;
      if (!existing.has(candidate.toLowerCase())) {
        return candidate;
      }
    }
    return `${base}_${Date.now()}.db`;
  }

  async create(fileName: string): Promise<{ fileName: string; count: number }> {
    return this.enqueue(async () => {
      await this.closeCurrent();
      const finalFileName = await this.uniqueFileName(fileName);
      const opfsName = opfsNameFor(finalFileName);
      const client = new SQLocal({ databasePath: opfsName });
      try {
        await applySchema(client, finalFileName);
        const info = await client.getDatabaseInfo();
        const now = Date.now();
        const meta = await readMetaMap();
        meta[opfsName] = {
          fileName: finalFileName,
          opfsName,
          source: "STAGING",
          sizeBytes: info.databaseSizeBytes ?? 0,
          lastModified: now,
        };
        await writeMetaMap(meta);

        this.client = client;
        this.activeFileName = finalFileName;
        this.activeOpfsName = opfsName;
        this.activeSource = "STAGING";
        return { fileName: finalFileName, count: 0 };
      } catch (err) {
        try {
          await client.destroy();
        } catch {
          // ignore
        }
        throw err;
      }
    });
  }

  async resume(option: MissionDbOption): Promise<{
    fileName: string;
    count: number;
  }> {
    return this.enqueue(async () => {
      await this.closeCurrent();
      const opfsName = option.uri.startsWith("opfs://")
        ? option.uri.slice("opfs://".length)
        : opfsNameFor(option.fileName);

      // Verify existing OPFS bytes before handing the file to SQLite.
      const root = await getOpfsRoot();
      if (root) {
        let handle: FileSystemFileHandle;
        try {
          handle = await root.getFileHandle(opfsName, { create: false });
        } catch {
          throw new Error(`Mission file not found: ${option.fileName}`);
        }
        const file = await handle.getFile();
        const headerBytes = new Uint8Array(
          await file.slice(0, 128).arrayBuffer(),
        );
        if (!isValidSqliteBytes(headerBytes)) {
          throw new Error(
            `Cannot open "${option.fileName}": file is corrupted or not a valid SQLite database.`,
          );
        }
      }

      const client = new SQLocal({ databasePath: opfsName });
      try {
        const integrity = await client.sql`PRAGMA quick_check`;
        const firstCheck = integrity[0] as Record<string, unknown> | undefined;
        const checkValue = firstCheck
          ? String(Object.values(firstCheck)[0] ?? "").toLowerCase()
          : "";
        if (checkValue !== "" && checkValue !== "ok") {
          throw new Error(
            `Database integrity check failed for "${option.fileName}".`,
          );
        }

        await applySchema(client, option.fileName);
        const rows = await client.sql`
          SELECT COUNT(*) AS count FROM mission_events
        `;
        const rawCount = (rows[0] as Record<string, unknown> | undefined)
          ?.count;
        const count = Number.isFinite(Number(rawCount)) ? Number(rawCount) : 0;

        this.client = client;
        this.activeFileName = option.fileName;
        this.activeOpfsName = opfsName;
        this.activeSource = option.source;
        return { fileName: option.fileName, count };
      } catch (err) {
        try {
          await client.destroy();
        } catch {
          // ignore
        }
        throw err;
      }
    });
  }

  async appendEvent(event: MissionEventRecord): Promise<boolean> {
    if (!this.client) return false;
    return this.enqueue(async () => {
      const client = this.client;
      if (!client) return false;

      const extraJson = serializeExtra(event.extraFields);
      await client.sql`
        INSERT INTO mission_events (
          timestamp,
          category,
          source_id,
          destination_id,
          channel,
          packet_id,
          latitude,
          longitude,
          altitude,
          battery_level,
          voltage,
          snr,
          rssi,
          payload,
          extra_fields
        ) VALUES (
          ${Math.round(event.timestamp)},
          ${event.category},
          ${event.sourceId},
          ${event.destinationId},
          ${event.channel ?? null},
          ${event.packetId ?? null},
          ${event.latitude ?? null},
          ${event.longitude ?? null},
          ${event.altitude ?? null},
          ${event.batteryLevel ?? null},
          ${event.voltage ?? null},
          ${event.snr ?? null},
          ${event.rssi ?? null},
          ${event.payload},
          ${extraJson}
        )
      `;
      return true;
    });
  }

  async stopAndSave(): Promise<StopSaveResult> {
    return this.enqueue(async () => {
      const client = this.client;
      const fileName = this.activeFileName;
      const opfsName = this.activeOpfsName;
      const currentSource = this.activeSource;

      if (!client || !fileName || !opfsName) {
        throw new Error("No active mission recording to stop.");
      }

      const now = Date.now();
      await client.sql`
        INSERT OR REPLACE INTO mission_meta (key, value) VALUES ('updated_at', ${String(now)})
      `;

      const dbFile = await client.getDatabaseFile();
      const dbBlob = new Blob([dbFile], { type: "application/x-sqlite3" });

      let savedLocation = `${fileName} (staging)`;
      let nextSource: MissionDbSource = currentSource;
      let exported = false;
      let cancelled = false;

      const win = globalThis.window as WindowWithSavePicker | undefined;
      if (win && typeof win.showSaveFilePicker === "function") {
        try {
          const handle = await win.showSaveFilePicker({
            suggestedName: fileName,
            types: [
              {
                description: "SQLite Mission Database",
                accept: { "application/x-sqlite3": [".db"] },
              },
            ],
          });
          const writable = await handle.createWritable();
          await writable.write(dbBlob);
          await writable.close();
          savedLocation = handle.name || fileName;
          nextSource = "DOWNLOADS";
          exported = true;
        } catch (err) {
          if (err instanceof DOMException && err.name === "AbortError") {
            cancelled = true;
            savedLocation = `${fileName} (unsaved staging)`;
          } else {
            // Fallback to Blob download if File System Access API write fails.
            triggerBlobDownload(dbBlob, fileName);
            savedLocation = `Downloads/${fileName}`;
            nextSource = "DOWNLOADS";
            exported = true;
          }
        }
      } else {
        triggerBlobDownload(dbBlob, fileName);
        savedLocation = `Downloads/${fileName}`;
        nextSource = "DOWNLOADS";
        exported = true;
      }

      const meta = await readMetaMap();
      meta[opfsName] = {
        fileName,
        opfsName,
        source: nextSource,
        sizeBytes: dbBlob.size,
        lastModified: now,
        lastSavedLocation: exported
          ? savedLocation
          : meta[opfsName]?.lastSavedLocation,
      };
      await writeMetaMap(meta);

      await this.closeCurrent();
      return {
        savedLocation,
        source: nextSource,
        exported,
        cancelled,
      };
    });
  }

  async importExternalDb(file: File): Promise<MissionDbOption> {
    return this.enqueue(async () => {
      const sanitized = sanitizeMissionName(file.name);
      if (!sanitized.valid) {
        throw new Error("Selected file name is not a valid mission .db name.");
      }

      const bytes = new Uint8Array(await file.arrayBuffer());
      if (!isValidSqliteBytes(bytes)) {
        throw new Error(
          `Cannot import "${file.name}": file is corrupted or not a valid SQLite database.`,
        );
      }

      const targetName = await this.uniqueFileName(sanitized.fileName);
      const opfsName = opfsNameFor(targetName);
      const client = new SQLocal({ databasePath: opfsName });
      try {
        await client.overwriteDatabaseFile(
          new Blob([bytes as BlobPart], { type: "application/x-sqlite3" }),
        );
        const integrity = await client.sql`PRAGMA quick_check`;
        const firstCheck = integrity[0] as Record<string, unknown> | undefined;
        const checkValue = firstCheck
          ? String(Object.values(firstCheck)[0] ?? "").toLowerCase()
          : "";
        if (checkValue !== "" && checkValue !== "ok") {
          await client.deleteDatabaseFile();
          throw new Error(
            `Database integrity check failed for "${file.name}".`,
          );
        }
        await applySchema(client, targetName);
        const finalFile = await client.getDatabaseFile();
        const now = file.lastModified || Date.now();
        const meta = await readMetaMap();
        meta[opfsName] = {
          fileName: targetName,
          opfsName,
          source: "SAVED",
          sizeBytes: finalFile.size,
          lastModified: now,
          lastSavedLocation: file.name,
        };
        await writeMetaMap(meta);

        return {
          fileName: targetName,
          source: "SAVED",
          uri: uriFor(opfsName),
          sizeBytes: finalFile.size,
          lastModified: now,
        };
      } finally {
        try {
          await client.destroy();
        } catch {
          // ignore
        }
      }
    });
  }

  async listMissions(): Promise<MissionDbOption[]> {
    const meta = await readMetaMap();
    const opfsFiles = await listOpfsMissionFiles();
    const byOpfs = new Map<string, MissionDbOption>();

    for (const file of opfsFiles) {
      const existingMeta = meta[file.opfsName];
      byOpfs.set(file.opfsName, {
        fileName: file.fileName,
        source: existingMeta?.source ?? "STAGING",
        uri: uriFor(file.opfsName),
        sizeBytes: file.sizeBytes,
        lastModified: Math.max(
          file.lastModified,
          existingMeta?.lastModified ?? 0,
        ),
      });
    }

    for (const entry of Object.values(meta)) {
      if (byOpfs.has(entry.opfsName)) continue;
      // Include only entries that still exist in OPFS so stale rows aren't listed.
    }

    return [...byOpfs.values()].sort(
      (a, b) =>
        b.lastModified - a.lastModified || a.fileName.localeCompare(b.fileName),
    );
  }
}

export const missionRecorderDb = new MissionRecorderDbAdapter();
