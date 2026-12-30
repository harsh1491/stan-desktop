import {
  addProtocol,
  type LayerSpecification,
  type SourceSpecification,
  type StyleSpecification,
} from "maplibre-gl";
import type {
  MbtilesKind,
  MbtilesMetadata,
  MbtilesReader,
} from "./mbtilesReader.ts";
import {
  buildDefaultOfflineVectorStyle,
  buildOfflineSatelliteLabelLayers,
} from "./offlineVectorStyle.ts";

/** Self-contained online street style with baked-in place and road names. */
export const ONLINE_STREET_STYLE: StyleSpecification = {
  version: 8,
  sources: {
    "esri-world-street": {
      type: "raster",
      tiles: [
        "https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/{z}/{y}/{x}",
      ],
      tileSize: 256,
      maxzoom: 19,
      attribution:
        "Tiles &copy; Esri &mdash; Source: Esri, DeLorme, NAVTEQ, TomTom, Intermap, iPC, USGS, FAO, NPS, NRCAN, GeoBase, Kadaster NL, Ordnance Survey, Esri Japan, METI, Esri China (Hong Kong), and the GIS User Community",
    },
  },
  layers: [
    {
      id: "esri-world-street-layer",
      type: "raster",
      source: "esri-world-street",
      minzoom: 0,
      maxzoom: 22,
    },
  ],
};

/** Online satellite imagery with Esri road and boundaries/places label overlays. */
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
    "esri-world-transportation": {
      type: "raster",
      tiles: [
        "https://server.arcgisonline.com/ArcGIS/rest/services/Reference/World_Transportation/MapServer/tile/{z}/{y}/{x}",
      ],
      tileSize: 256,
      maxzoom: 19,
    },
    "esri-world-boundaries-places": {
      type: "raster",
      tiles: [
        "https://server.arcgisonline.com/ArcGIS/rest/services/Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}",
      ],
      tileSize: 256,
      maxzoom: 19,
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
    {
      id: "esri-world-transportation-layer",
      type: "raster",
      source: "esri-world-transportation",
      minzoom: 0,
      maxzoom: 22,
    },
    {
      id: "esri-world-boundaries-places-layer",
      type: "raster",
      source: "esri-world-boundaries-places",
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

export interface OfflineVectorLabelOverlay {
  readonly meta: MbtilesMetadata;
  readonly version: number;
  readonly glyphsUrl: string | null;
}

export function buildOfflineRasterStyle(
  meta: MbtilesMetadata,
  version: number,
  vectorOverlay?: OfflineVectorLabelOverlay | null,
): StyleSpecification {
  const source: SourceSpecification = {
    type: "raster",
    tiles: [`mbtiles://raster/{z}/{x}/{y}?v=${version}`],
    tileSize: 256,
    minzoom: meta.minzoom ?? 0,
    maxzoom: meta.maxzoom ?? 19,
    ...(meta.bounds ? { bounds: meta.bounds } : {}),
  };

  const sources: Record<string, SourceSpecification> = {
    "offline-raster": source,
  };
  const layers: LayerSpecification[] = [
    {
      id: "offline-raster-layer",
      type: "raster",
      source: "offline-raster",
      minzoom: 0,
      maxzoom: 22,
    },
  ];

  const glyphsUrl = vectorOverlay?.glyphsUrl ?? null;
  if (vectorOverlay && glyphsUrl) {
    sources["offline-vector-labels"] = {
      type: "vector",
      tiles: [`mbtiles://vector/{z}/{x}/{y}?v=${vectorOverlay.version}`],
      minzoom: vectorOverlay.meta.minzoom ?? 0,
      maxzoom: vectorOverlay.meta.maxzoom ?? 14,
      ...(vectorOverlay.meta.bounds
        ? { bounds: vectorOverlay.meta.bounds }
        : {}),
    };
    layers.push(
      ...buildOfflineSatelliteLabelLayers(
        vectorOverlay.meta,
        "offline-vector-labels",
      ),
    );
  }

  return {
    version: 8,
    ...(glyphsUrl ? { glyphs: glyphsUrl } : {}),
    sources,
    layers,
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
