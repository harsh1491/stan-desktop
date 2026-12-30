import { useSyncExternalStore } from "react";
import {
  ensureMbtilesProtocol,
  registerMbtilesReader,
} from "./mbtilesProtocol.ts";
import type {
  MbtilesKind,
  MbtilesMetadata,
  MbtilesReader,
} from "./mbtilesReader.ts";

export type MapNetworkMode = "online" | "offline";
export type MapLayerMode = "street" | "satellite";

export interface LoadedArchive {
  readonly fileName: string;
  readonly meta: MbtilesMetadata;
  readonly reader: MbtilesReader;
  readonly version: number;
}

export interface OfflineMapState {
  readonly networkMode: MapNetworkMode;
  readonly layerMode: MapLayerMode;
  readonly vectorArchive: LoadedArchive | null;
  readonly rasterArchive: LoadedArchive | null;
  readonly glyphsUrl: string | null;
}

let state: OfflineMapState = {
  networkMode: "online",
  layerMode: "satellite",
  vectorArchive: null,
  rasterArchive: null,
  glyphsUrl: null,
};

let glyphsProbed = false;
const listeners = new Set<() => void>();

function emit(next: OfflineMapState): void {
  state = next;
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

function getSnapshot(): OfflineMapState {
  return state;
}

export function useOfflineMapStore(): OfflineMapState {
  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
}

export function setOfflineMapNetworkMode(networkMode: MapNetworkMode): void {
  if (state.networkMode === networkMode) return;
  emit({ ...state, networkMode });
}

export function setOfflineMapLayerMode(layerMode: MapLayerMode): void {
  if (state.layerMode === layerMode) return;
  emit({ ...state, layerMode });
}

export function setOfflineArchive(
  kind: MbtilesKind,
  archive: LoadedArchive,
): void {
  ensureMbtilesProtocol();
  registerMbtilesReader(kind, archive.reader);

  if (kind === "vector") {
    state.vectorArchive?.reader.dispose();
    emit({
      ...state,
      vectorArchive: archive,
      networkMode: "offline",
      layerMode: "street",
    });
  } else {
    state.rasterArchive?.reader.dispose();
    emit({
      ...state,
      rasterArchive: archive,
      networkMode: "offline",
      layerMode: "satellite",
    });
  }
}

export function clearOfflineArchive(kind: MbtilesKind): void {
  registerMbtilesReader(kind, null);

  if (kind === "vector") {
    state.vectorArchive?.reader.dispose();
    emit({ ...state, vectorArchive: null });
  } else {
    state.rasterArchive?.reader.dispose();
    emit({ ...state, rasterArchive: null });
  }
}

export function ensureOfflineGlyphsProbed(): void {
  if (glyphsProbed) return;
  glyphsProbed = true;

  const baseUrl = new URL(
    import.meta.env.BASE_URL,
    globalThis.location.href,
  ).toString();
  const normalizedBase = baseUrl.endsWith("/") ? baseUrl : `${baseUrl}/`;
  const probeUrl = `${normalizedBase}glyphs/Open%20Sans%20Regular/0-255.pbf`;

  void fetch(probeUrl, { method: "GET" })
    .then(async (res) => {
      const ct = (res.headers.get("content-type") ?? "").toLowerCase();
      if (!res.ok || ct.includes("text/html")) return;
      const buf = await res.arrayBuffer();
      if (buf.byteLength > 100) {
        emit({
          ...state,
          glyphsUrl: `${normalizedBase}glyphs/{fontstack}/{range}.pbf`,
        });
      }
    })
    .catch(() => {
      // Without local .pbf glyphs, vector geometry still renders without text labels.
    });
}
