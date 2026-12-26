import {
  addProtocol,
  type SourceSpecification,
  type StyleSpecification,
} from "maplibre-gl";
import type {
  MbtilesKind,
  MbtilesMetadata,
  MbtilesReader,
} from "./mbtilesReader.ts";
import { buildDefaultOfflineVectorStyle } from "./offlineVectorStyle.ts";

export const ONLINE_STREET_STYLE =
  "https://raw.githubusercontent.com/hc-oss/maplibre-gl-styles/master/styles/osm-mapnik/v8/default.json";

export const ONLINE_SATELLITE_STYLE: StyleSpecification = {
  version: 8,
  sources: {
    "esri-world-imagery": {
      type: "raster",
      tiles: [
        "https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}",
      ],
      tileSize: 256,
      maxzoom: 19,
      attribution:
        "Tiles &copy; Esri &mdash; Source: Esri, Maxar, Earthstar Geographics, and the GIS User Community",
    },
  },
  layers: [
    {
      id: "esri-world-imagery-layer",
      type: "raster",
      source: "esri-world-imagery",
      minzoom: 0,
      maxzoom: 22,
    },
  ],
};

// 1x1 transparent PNG returned for missing raster tiles inside a regional archive.
const TRANSPARENT_PNG = new Uint8Array([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d, 0x49,
  0x48, 0x44, 0x52, 0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x01, 0x08, 0x06,
  0x00, 0x00, 0x00, 0x1f, 0x15, 0xc4, 0x89, 0x00, 0x00, 0x00, 0x0d, 0x49, 0x44,
  0x41, 0x54, 0x78, 0x9c, 0x63, 0x60, 0x60, 0x60, 0x60, 0x00, 0x00, 0x00, 0x05,
  0x00, 0x01, 0xa5, 0xf6, 0x45, 0x40, 0x00, 0x00, 0x00, 0x00, 0x49, 0x45, 0x4e,
  0x44, 0xae, 0x42, 0x60, 0x82,
]);

const readers = new Map<MbtilesKind, MbtilesReader>();
let protocolRegistered = false;

async function decompressGzip(bytes: Uint8Array): Promise<ArrayBuffer> {
  if (typeof DecompressionStream === "undefined") {
    throw new Error(
      "This browser does not support gzip decompression for vector tiles.",
    );
  }
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  const stream = new Blob([copy])
    .stream()
    .pipeThrough(new DecompressionStream("gzip"));
  return new Response(stream).arrayBuffer();
}

export function ensureMbtilesProtocol(): void {
  if (protocolRegistered) return;
  protocolRegistered = true;

  addProtocol("mbtiles", async (params) => {
    const match = params.url.match(
      /^mbtiles:\/\/([^/?#]+)\/(\d+)\/(\d+)\/(\d+)/,
    );
    if (!match) {
      throw new Error(`Invalid mbtiles URL: ${params.url}`);
    }
    const [, rawKind, rawZ, rawX, rawY] = match;
    if (!rawKind || !rawZ || !rawX || !rawY) {
      throw new Error(`Invalid mbtiles URL: ${params.url}`);
    }
    const kind = rawKind as MbtilesKind;
    const z = Number.parseInt(rawZ, 10);
    const x = Number.parseInt(rawX, 10);
    const y = Number.parseInt(rawY, 10);

    const reader = readers.get(kind);
    if (!reader) {
      return kind === "raster"
        ? { data: TRANSPARENT_PNG.slice().buffer }
        : { data: new ArrayBuffer(0) };
    }

    const tile = await reader.getTile(z, x, y);
    if (!tile || tile.byteLength === 0) {
      return kind === "raster"
        ? { data: TRANSPARENT_PNG.slice().buffer }
        : { data: new ArrayBuffer(0) };
    }

    if (
      kind === "vector" &&
      tile.byteLength >= 2 &&
      tile[0] === 0x1f &&
      tile[1] === 0x8b
    ) {
      const uncompressed = await decompressGzip(tile);
      return { data: uncompressed };
    }

    return { data: tile.slice().buffer };
  });
}

export function registerMbtilesReader(
  kind: MbtilesKind,
  reader: MbtilesReader | null,
): void {
  ensureMbtilesProtocol();
  if (reader) {
    readers.set(kind, reader);
  } else {
    readers.delete(kind);
  }
}

export function buildBlankStyle(isDark: boolean): StyleSpecification {
  return {
    version: 8,
    sources: {},
    layers: [
      {
        id: "offline-blank-bg",
        type: "background",
        paint: {
          "background-color": isDark ? "#120d18" : "#f3f1f6",
        },
      },
    ],
  };
}

export function buildOfflineRasterStyle(
  meta: MbtilesMetadata,
  version: number,
): StyleSpecification {
  const source: SourceSpecification = {
    type: "raster",
    tiles: [`mbtiles://raster/{z}/{x}/{y}?v=${version}`],
    tileSize: 256,
    minzoom: meta.minzoom ?? 0,
    maxzoom: meta.maxzoom ?? 19,
    ...(meta.bounds ? { bounds: meta.bounds } : {}),
  };
  return {
    version: 8,
    sources: {
      "offline-raster": source,
    },
    layers: [
      {
        id: "offline-raster-layer",
        type: "raster",
        source: "offline-raster",
        minzoom: 0,
        maxzoom: 22,
      },
    ],
  };
}

export function buildOfflineVectorStyle(
  meta: MbtilesMetadata,
  version: number,
  isDark: boolean,
  glyphsUrl: string | null,
): StyleSpecification {
  return buildDefaultOfflineVectorStyle(meta, version, isDark, glyphsUrl);
}
