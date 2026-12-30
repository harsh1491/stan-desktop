import type { LayerSpecification, StyleSpecification } from "maplibre-gl";
import type { MbtilesMetadata } from "./mbtilesReader.ts";

/**
 * Optional: paste your own full MapLibre v8 style JSON here to override
 * the built-in OpenMapTiles style below. All `type: "vector"` sources are
 * automatically rewritten to read from your loaded `.mbtiles` file.
 */
export const CUSTOM_OFFLINE_VECTOR_STYLE: StyleSpecification | null = null;

const OPENMAPTILES_LAYERS = new Set([
  "water",
  "waterway",
  "landcover",
  "landuse",
  "park",
  "building",
  "transportation",
  "boundary",
  "place",
  "water_name",
  "transportation_name",
  "aeroway",
]);

function extractVectorLayerIds(meta: MbtilesMetadata): string[] {
  const rawJson = meta.raw.json;
  if (!rawJson) return [];
  try {
    const parsed = JSON.parse(rawJson) as {
      vector_layers?: Array<{ id?: unknown }>;
    };
    if (!Array.isArray(parsed.vector_layers)) return [];
    return parsed.vector_layers
      .map((entry) => (typeof entry?.id === "string" ? entry.id : null))
      .filter((id): id is string => id !== null && id.length > 0);
  } catch {
    return [];
  }
}

function buildOpenMapTilesLayers(
  isDark: boolean,
  available: Set<string>,
  includeLabels: boolean,
): LayerSpecification[] {
  const has = (name: string) => available.size === 0 || available.has(name);

  const p = isDark
    ? {
        bg: "#16131c",
        wood: "#1d2a22",
        grass: "#1b261f",
        park: "#1e2e24",
        residential: "#1e1a27",
        commercial: "#241e2f",
        industrial: "#221e28",
        water: "#1a2f4a",
        waterway: "#234066",
        aeroway: "#262130",
        building: "#252030",
        buildingOutline: "#332c42",
        casing: "#0f0c14",
        minorRoad: "#352f42",
        serviceRoad: "#2b2636",
        tertiary: "#433b54",
        secondary: "#594868",
        primary: "#6e4e7f",
        trunk: "#7f4f8e",
        motorway: "#9653a8",
        rail: "#4a4358",
        admin4: "#524663",
        admin2: "#7d6896",
        labelText: "#efeaf5",
        labelMuted: "#b9aec8",
        labelWater: "#7fb4e8",
        labelHalo: "#120d18",
      }
    : {
        bg: "#f2efe9",
        wood: "#d5e4c8",
        grass: "#e3ecd3",
        park: "#cfe5c1",
        residential: "#eae5dc",
        commercial: "#efe2e2",
        industrial: "#e6e3e8",
        water: "#a6ccf0",
        waterway: "#8fbce6",
        aeroway: "#e4e0ea",
        building: "#d8d1c7",
        buildingOutline: "#c2b8aa",
        casing: "#d1cbc2",
        minorRoad: "#ffffff",
        serviceRoad: "#f8f6f2",
        tertiary: "#fff9db",
        secondary: "#ffe9a8",
        primary: "#ffd599",
        trunk: "#f9c08a",
        motorway: "#e8a5c4",
        rail: "#9b96a3",
        admin4: "#b6a5c4",
        admin2: "#8c65a6",
        labelText: "#231c2b",
        labelMuted: "#594f63",
        labelWater: "#3b6e9c",
        labelHalo: "#ffffff",
      };

  const layers: Record<string, unknown>[] = [
    {
      id: "background",
      type: "background",
      paint: { "background-color": p.bg },
    },
  ];

  if (has("landcover")) {
    layers.push(
      {
        id: "landcover-grass",
        type: "fill",
        source: "openmaptiles",
        "source-layer": "landcover",
        filter: [
          "all",
          ["==", ["geometry-type"], "Polygon"],
          [
            "in",
            ["get", "class"],
            ["literal", ["grass", "farmland", "wetland", "crop"]],
          ],
        ],
        paint: { "fill-color": p.grass, "fill-opacity": 0.7 },
      },
      {
        id: "landcover-wood",
        type: "fill",
        source: "openmaptiles",
        "source-layer": "landcover",
        filter: [
          "all",
          ["==", ["geometry-type"], "Polygon"],
          ["==", ["get", "class"], "wood"],
        ],
        paint: { "fill-color": p.wood, "fill-opacity": 0.75 },
      },
    );
  }

  if (has("park")) {
    layers.push({
      id: "park",
      type: "fill",
      source: "openmaptiles",
      "source-layer": "park",
      filter: ["==", ["geometry-type"], "Polygon"],
      paint: { "fill-color": p.park, "fill-opacity": 0.8 },
    });
  }

  if (has("landuse")) {
    layers.push(
      {
        id: "landuse-residential",
        type: "fill",
        source: "openmaptiles",
        "source-layer": "landuse",
        filter: [
          "all",
          ["==", ["geometry-type"], "Polygon"],
          ["in", ["get", "class"], ["literal", ["residential", "suburb"]]],
        ],
        paint: { "fill-color": p.residential, "fill-opacity": 0.65 },
      },
      {
        id: "landuse-commercial",
        type: "fill",
        source: "openmaptiles",
        "source-layer": "landuse",
        filter: [
          "all",
          ["==", ["geometry-type"], "Polygon"],
          [
            "in",
            ["get", "class"],
            ["literal", ["commercial", "retail", "hospital", "school"]],
          ],
        ],
        paint: { "fill-color": p.commercial, "fill-opacity": 0.65 },
      },
      {
        id: "landuse-industrial",
        type: "fill",
        source: "openmaptiles",
        "source-layer": "landuse",
        filter: [
          "all",
          ["==", ["geometry-type"], "Polygon"],
          ["in", ["get", "class"], ["literal", ["industrial", "railway"]]],
        ],
        paint: { "fill-color": p.industrial, "fill-opacity": 0.65 },
      },
    );
  }

  if (has("water")) {
    layers.push({
      id: "water",
      type: "fill",
      source: "openmaptiles",
      "source-layer": "water",
      filter: ["==", ["geometry-type"], "Polygon"],
      paint: { "fill-color": p.water },
    });
  }

  if (has("waterway")) {
    layers.push({
      id: "waterway",
      type: "line",
      source: "openmaptiles",
      "source-layer": "waterway",
      filter: ["==", ["geometry-type"], "LineString"],
      layout: { "line-cap": "round", "line-join": "round" },
      paint: {
        "line-color": p.waterway,
        "line-width": [
          "interpolate",
          ["linear"],
          ["zoom"],
          7,
          0.6,
          12,
          1.8,
          16,
          4.0,
        ],
      },
    });
  }

  if (has("aeroway")) {
    layers.push(
      {
        id: "aeroway-area",
        type: "fill",
        source: "openmaptiles",
        "source-layer": "aeroway",
        filter: ["==", ["geometry-type"], "Polygon"],
        paint: { "fill-color": p.aeroway },
      },
      {
        id: "aeroway-runway",
        type: "line",
        source: "openmaptiles",
        "source-layer": "aeroway",
        filter: ["==", ["geometry-type"], "LineString"],
        layout: { "line-cap": "butt" },
        paint: {
          "line-color": p.casing,
          "line-width": ["interpolate", ["linear"], ["zoom"], 10, 2, 16, 14],
        },
      },
    );
  }

  if (has("building")) {
    layers.push({
      id: "building",
      type: "fill",
      source: "openmaptiles",
      "source-layer": "building",
      minzoom: 12,
      filter: ["==", ["geometry-type"], "Polygon"],
      paint: {
        "fill-color": p.building,
        "fill-outline-color": p.buildingOutline,
        "fill-opacity": [
          "interpolate",
          ["linear"],
          ["zoom"],
          12,
          0.35,
          14,
          0.9,
        ],
      },
    });
  }

  if (has("transportation")) {
    layers.push(
      {
        id: "road-casing-major",
        type: "line",
        source: "openmaptiles",
        "source-layer": "transportation",
        minzoom: 8,
        filter: [
          "all",
          ["==", ["geometry-type"], "LineString"],
          [
            "in",
            ["get", "class"],
            ["literal", ["motorway", "trunk", "primary", "secondary"]],
          ],
        ],
        layout: { "line-cap": "round", "line-join": "round" },
        paint: {
          "line-color": p.casing,
          "line-width": [
            "interpolate",
            ["linear"],
            ["zoom"],
            8,
            1.6,
            12,
            4.5,
            16,
            14,
          ],
        },
      },
      {
        id: "road-service",
        type: "line",
        source: "openmaptiles",
        "source-layer": "transportation",
        minzoom: 13,
        filter: [
          "all",
          ["==", ["geometry-type"], "LineString"],
          ["in", ["get", "class"], ["literal", ["service", "track", "path"]]],
        ],
        layout: { "line-cap": "round", "line-join": "round" },
        paint: {
          "line-color": p.serviceRoad,
          "line-width": ["interpolate", ["linear"], ["zoom"], 13, 0.8, 16, 3.2],
        },
      },
      {
        id: "road-minor",
        type: "line",
        source: "openmaptiles",
        "source-layer": "transportation",
        minzoom: 11,
        filter: [
          "all",
          ["==", ["geometry-type"], "LineString"],
          [
            "in",
            ["get", "class"],
            [
              "literal",
              [
                "minor",
                "street",
                "unclassified",
                "residential",
                "living_street",
                "road",
              ],
            ],
          ],
        ],
        layout: { "line-cap": "round", "line-join": "round" },
        paint: {
          "line-color": p.minorRoad,
          "line-width": [
            "interpolate",
            ["linear"],
            ["zoom"],
            11,
            0.7,
            14,
            2.4,
            16,
            6.5,
          ],
        },
      },
      {
        id: "road-tertiary",
        type: "line",
        source: "openmaptiles",
        "source-layer": "transportation",
        minzoom: 9,
        filter: [
          "all",
          ["==", ["geometry-type"], "LineString"],
          ["==", ["get", "class"], "tertiary"],
        ],
        layout: { "line-cap": "round", "line-join": "round" },
        paint: {
          "line-color": p.tertiary,
          "line-width": [
            "interpolate",
            ["linear"],
            ["zoom"],
            9,
            0.7,
            13,
            2.8,
            16,
            7.5,
          ],
        },
      },
      {
        id: "road-secondary",
        type: "line",
        source: "openmaptiles",
        "source-layer": "transportation",
        minzoom: 8,
        filter: [
          "all",
          ["==", ["geometry-type"], "LineString"],
          ["==", ["get", "class"], "secondary"],
        ],
        layout: { "line-cap": "round", "line-join": "round" },
        paint: {
          "line-color": p.secondary,
          "line-width": [
            "interpolate",
            ["linear"],
            ["zoom"],
            8,
            0.8,
            12,
            2.8,
            16,
            9,
          ],
        },
      },
      {
        id: "road-primary",
        type: "line",
        source: "openmaptiles",
        "source-layer": "transportation",
        minzoom: 6,
        filter: [
          "all",
          ["==", ["geometry-type"], "LineString"],
          ["==", ["get", "class"], "primary"],
        ],
        layout: { "line-cap": "round", "line-join": "round" },
        paint: {
          "line-color": p.primary,
          "line-width": [
            "interpolate",
            ["linear"],
            ["zoom"],
            6,
            0.7,
            12,
            3.2,
            16,
            10,
          ],
        },
      },
      {
        id: "road-trunk",
        type: "line",
        source: "openmaptiles",
        "source-layer": "transportation",
        minzoom: 5,
        filter: [
          "all",
          ["==", ["geometry-type"], "LineString"],
          ["==", ["get", "class"], "trunk"],
        ],
        layout: { "line-cap": "round", "line-join": "round" },
        paint: {
          "line-color": p.trunk,
          "line-width": [
            "interpolate",
            ["linear"],
            ["zoom"],
            5,
            0.8,
            12,
            3.6,
            16,
            11,
          ],
        },
      },
      {
        id: "road-motorway",
        type: "line",
        source: "openmaptiles",
        "source-layer": "transportation",
        minzoom: 4,
        filter: [
          "all",
          ["==", ["geometry-type"], "LineString"],
          ["==", ["get", "class"], "motorway"],
        ],
        layout: { "line-cap": "round", "line-join": "round" },
        paint: {
          "line-color": p.motorway,
          "line-width": [
            "interpolate",
            ["linear"],
            ["zoom"],
            4,
            0.9,
            12,
            4.2,
            16,
            12,
          ],
        },
      },
      {
        id: "railway",
        type: "line",
        source: "openmaptiles",
        "source-layer": "transportation",
        minzoom: 9,
        filter: [
          "all",
          ["==", ["geometry-type"], "LineString"],
          ["in", ["get", "class"], ["literal", ["rail", "transit"]]],
        ],
        paint: {
          "line-color": p.rail,
          "line-width": ["interpolate", ["linear"], ["zoom"], 9, 0.7, 15, 2],
          "line-dasharray": [3, 3],
        },
      },
    );
  }

  if (has("boundary")) {
    layers.push(
      {
        id: "boundary-state",
        type: "line",
        source: "openmaptiles",
        "source-layer": "boundary",
        minzoom: 4,
        filter: [
          "all",
          ["==", ["geometry-type"], "LineString"],
          ["==", ["get", "admin_level"], 4],
        ],
        paint: {
          "line-color": p.admin4,
          "line-width": ["interpolate", ["linear"], ["zoom"], 4, 0.6, 10, 1.4],
          "line-dasharray": [3, 2],
        },
      },
      {
        id: "boundary-country",
        type: "line",
        source: "openmaptiles",
        "source-layer": "boundary",
        filter: [
          "all",
          ["==", ["geometry-type"], "LineString"],
          ["==", ["get", "admin_level"], 2],
        ],
        paint: {
          "line-color": p.admin2,
          "line-width": ["interpolate", ["linear"], ["zoom"], 2, 0.9, 10, 2.2],
        },
      },
    );
  }

  if (includeLabels) {
    if (has("water_name")) {
      layers.push({
        id: "water-name",
        type: "symbol",
        source: "openmaptiles",
        "source-layer": "water_name",
        minzoom: 5,
        layout: {
          "text-field": [
            "coalesce",
            ["get", "name:en"],
            ["get", "name_en"],
            ["get", "name:latin"],
            ["get", "name"],
          ],
          "text-font": ["Open Sans Regular"],
          "text-size": ["interpolate", ["linear"], ["zoom"], 5, 10, 12, 13],
        },
        paint: {
          "text-color": p.labelWater,
          "text-halo-color": p.labelHalo,
          "text-halo-width": 1.2,
        },
      });
    }

    if (has("transportation_name")) {
      layers.push({
        id: "transportation-name",
        type: "symbol",
        source: "openmaptiles",
        "source-layer": "transportation_name",
        minzoom: 12,
        layout: {
          "symbol-placement": "line",
          "text-field": [
            "coalesce",
            ["get", "name:en"],
            ["get", "name_en"],
            ["get", "name:latin"],
            ["get", "name"],
          ],
          "text-font": ["Open Sans Regular"],
          "text-size": ["interpolate", ["linear"], ["zoom"], 12, 10, 16, 12],
        },
        paint: {
          "text-color": p.labelMuted,
          "text-halo-color": p.labelHalo,
          "text-halo-width": 1.2,
        },
      });
    }

    if (has("place")) {
      layers.push(
        {
          id: "place-town",
          type: "symbol",
          source: "openmaptiles",
          "source-layer": "place",
          minzoom: 8,
          filter: [
            "in",
            ["get", "class"],
            ["literal", ["town", "village", "suburb", "neighbourhood"]],
          ],
          layout: {
            "text-field": [
              "coalesce",
              ["get", "name:en"],
              ["get", "name_en"],
              ["get", "name:latin"],
              ["get", "name"],
            ],
            "text-font": ["Open Sans Regular"],
            "text-size": ["interpolate", ["linear"], ["zoom"], 8, 10, 14, 13],
          },
          paint: {
            "text-color": p.labelMuted,
            "text-halo-color": p.labelHalo,
            "text-halo-width": 1.3,
          },
        },
        {
          id: "place-city",
          type: "symbol",
          source: "openmaptiles",
          "source-layer": "place",
          minzoom: 4,
          filter: ["==", ["get", "class"], "city"],
          layout: {
            "text-field": [
              "coalesce",
              ["get", "name:en"],
              ["get", "name_en"],
              ["get", "name:latin"],
              ["get", "name"],
            ],
            "text-font": ["Open Sans Regular"],
            "text-size": ["interpolate", ["linear"], ["zoom"], 4, 11, 10, 16],
          },
          paint: {
            "text-color": p.labelText,
            "text-halo-color": p.labelHalo,
            "text-halo-width": 1.5,
          },
        },
        {
          id: "place-country-state",
          type: "symbol",
          source: "openmaptiles",
          "source-layer": "place",
          minzoom: 2,
          filter: ["in", ["get", "class"], ["literal", ["country", "state"]]],
          layout: {
            "text-field": [
              "coalesce",
              ["get", "name:en"],
              ["get", "name_en"],
              ["get", "name:latin"],
              ["get", "name"],
            ],
            "text-font": ["Open Sans Regular"],
            "text-size": ["interpolate", ["linear"], ["zoom"], 2, 11, 6, 14],
          },
          paint: {
            "text-color": p.labelMuted,
            "text-halo-color": p.labelHalo,
            "text-halo-width": 1.4,
          },
        },
      );
    }
  }

  return layers as unknown as LayerSpecification[];
}

function buildGenericFallbackLayers(
  layerIds: string[],
  isDark: boolean,
  includeLabels: boolean,
): LayerSpecification[] {
  const layers: Record<string, unknown>[] = [
    {
      id: "background",
      type: "background",
      paint: { "background-color": isDark ? "#16131c" : "#f2efe9" },
    },
  ];

  for (const id of layerIds) {
    const key = id.toLowerCase();
    const fillColor = /water|ocean|sea|lake/.test(key)
      ? isDark
        ? "#1a2f4a"
        : "#a6ccf0"
      : /park|forest|wood|green|grass|landcover|earth|land/.test(key)
        ? isDark
          ? "#1e2e24"
          : "#d5e4c8"
        : /building/.test(key)
          ? isDark
            ? "#252030"
            : "#d8d1c7"
          : isDark
            ? "#211c2b"
            : "#e6e1d9";

    const lineColor = /water|river|stream/.test(key)
      ? isDark
        ? "#234066"
        : "#8fbce6"
      : /bound|admin|border/.test(key)
        ? isDark
          ? "#7d6896"
          : "#8c65a6"
        : /road|street|highway|transport|transit|rail/.test(key)
          ? isDark
            ? "#7f4f8e"
            : "#c9967a"
          : isDark
            ? "#4a4358"
            : "#a69ea8";

    layers.push(
      {
        id: `auto-fill-${id}`,
        type: "fill",
        source: "openmaptiles",
        "source-layer": id,
        filter: ["==", ["geometry-type"], "Polygon"],
        paint: { "fill-color": fillColor, "fill-opacity": 0.8 },
      },
      {
        id: `auto-line-${id}`,
        type: "line",
        source: "openmaptiles",
        "source-layer": id,
        filter: ["==", ["geometry-type"], "LineString"],
        layout: { "line-cap": "round", "line-join": "round" },
        paint: {
          "line-color": lineColor,
          "line-width": /road|street|highway|transport/.test(key)
            ? ["interpolate", ["linear"], ["zoom"], 6, 0.8, 14, 3.0]
            : 1.0,
        },
      },
    );

    if (includeLabels && /place|label|name/.test(key)) {
      layers.push({
        id: `auto-label-${id}`,
        type: "symbol",
        source: "openmaptiles",
        "source-layer": id,
        minzoom: 5,
        filter: ["==", ["geometry-type"], "Point"],
        layout: {
          "text-field": [
            "coalesce",
            ["get", "name:en"],
            ["get", "name_en"],
            ["get", "name:latin"],
            ["get", "name"],
          ],
          "text-font": ["Open Sans Regular"],
          "text-size": 12,
        },
        paint: {
          "text-color": isDark ? "#efeaf5" : "#231c2b",
          "text-halo-color": isDark ? "#120d18" : "#ffffff",
          "text-halo-width": 1.3,
        },
      });
    }
  }

  return layers as unknown as LayerSpecification[];
}

export function buildDefaultOfflineVectorStyle(
  meta: MbtilesMetadata,
  version: number,
  isDark: boolean,
  glyphsUrl: string | null,
): StyleSpecification {
  const vectorSource = {
    type: "vector" as const,
    tiles: [`mbtiles://vector/{z}/{x}/{y}?v=${version}`],
    minzoom: meta.minzoom ?? 0,
    maxzoom: meta.maxzoom ?? 14,
    ...(meta.bounds ? { bounds: meta.bounds } : {}),
  };

  if (CUSTOM_OFFLINE_VECTOR_STYLE) {
    const cloned = JSON.parse(
      JSON.stringify(CUSTOM_OFFLINE_VECTOR_STYLE),
    ) as StyleSpecification;
    const sources = cloned.sources as Record<string, Record<string, unknown>>;
    let rewrote = false;
    for (const key of Object.keys(sources)) {
      const src = sources[key];
      if (src && src.type === "vector") {
        delete src.url;
        src.tiles = vectorSource.tiles;
        src.minzoom = vectorSource.minzoom;
        src.maxzoom = vectorSource.maxzoom;
        if (meta.bounds) {
          src.bounds = meta.bounds;
        } else {
          delete src.bounds;
        }
        rewrote = true;
      }
    }
    if (!rewrote) {
      sources.openmaptiles = vectorSource;
    }
    return cloned;
  }

  const layerIds = extractVectorLayerIds(meta);
  const available = new Set(layerIds);
  const matchesOpenMapTiles =
    layerIds.length === 0 || layerIds.some((id) => OPENMAPTILES_LAYERS.has(id));
  const includeLabels = glyphsUrl !== null;

  return {
    version: 8,
    ...(glyphsUrl ? { glyphs: glyphsUrl } : {}),
    sources: {
      openmaptiles: vectorSource,
    },
    layers: matchesOpenMapTiles
      ? buildOpenMapTilesLayers(isDark, available, includeLabels)
      : buildGenericFallbackLayers(layerIds, isDark, includeLabels),
  };
}

/**
 * High-contrast label-only layers overlaid on top of offline satellite raster
 * tiles when a vector .mbtiles archive is also loaded (100% offline).
 */
export function buildOfflineSatelliteLabelLayers(
  meta: MbtilesMetadata,
  sourceId: string,
): LayerSpecification[] {
  const layerIds = extractVectorLayerIds(meta);
  const available = new Set(layerIds);
  const has = (name: string) => available.size === 0 || available.has(name);
  const matchesOpenMapTiles =
    layerIds.length === 0 || layerIds.some((id) => OPENMAPTILES_LAYERS.has(id));
  const textField = [
    "coalesce",
    ["get", "name:en"],
    ["get", "name_en"],
    ["get", "name:latin"],
    ["get", "name"],
  ];

  const layers: Record<string, unknown>[] = [];

  if (matchesOpenMapTiles) {
    if (has("water_name")) {
      layers.push({
        id: "sat-label-water",
        type: "symbol",
        source: sourceId,
        "source-layer": "water_name",
        minzoom: 5,
        layout: {
          "text-field": textField,
          "text-font": ["Open Sans Regular"],
          "text-size": ["interpolate", ["linear"], ["zoom"], 5, 10, 12, 13],
        },
        paint: {
          "text-color": "#d8ecff",
          "text-halo-color": "#000000",
          "text-halo-width": 1.6,
        },
      });
    }

    if (has("transportation_name")) {
      layers.push({
        id: "sat-label-roads",
        type: "symbol",
        source: sourceId,
        "source-layer": "transportation_name",
        minzoom: 12,
        layout: {
          "symbol-placement": "line",
          "text-field": textField,
          "text-font": ["Open Sans Regular"],
          "text-size": ["interpolate", ["linear"], ["zoom"], 12, 10, 16, 12],
        },
        paint: {
          "text-color": "#ffffff",
          "text-halo-color": "#000000",
          "text-halo-width": 1.6,
        },
      });
    }

    if (has("place")) {
      layers.push(
        {
          id: "sat-label-place-minor",
          type: "symbol",
          source: sourceId,
          "source-layer": "place",
          minzoom: 10,
          filter: [
            "in",
            ["get", "class"],
            [
              "literal",
              [
                "village",
                "suburb",
                "neighbourhood",
                "hamlet",
                "locality",
                "isolated_dwelling",
              ],
            ],
          ],
          layout: {
            "text-field": textField,
            "text-font": ["Open Sans Regular"],
            "text-size": ["interpolate", ["linear"], ["zoom"], 10, 10, 15, 13],
          },
          paint: {
            "text-color": "#ffffff",
            "text-halo-color": "#000000",
            "text-halo-width": 1.8,
          },
        },
        {
          id: "sat-label-place-other",
          type: "symbol",
          source: sourceId,
          "source-layer": "place",
          minzoom: 11,
          filter: [
            "!",
            [
              "in",
              ["get", "class"],
              [
                "literal",
                [
                  "country",
                  "state",
                  "province",
                  "city",
                  "town",
                  "village",
                  "suburb",
                  "neighbourhood",
                  "hamlet",
                  "locality",
                  "isolated_dwelling",
                ],
              ],
            ],
          ],
          layout: {
            "text-field": textField,
            "text-font": ["Open Sans Regular"],
            "text-size": ["interpolate", ["linear"], ["zoom"], 11, 10, 15, 12],
          },
          paint: {
            "text-color": "#f1f5f9",
            "text-halo-color": "#000000",
            "text-halo-width": 1.7,
          },
        },
        {
          id: "sat-label-place-city",
          type: "symbol",
          source: sourceId,
          "source-layer": "place",
          minzoom: 4,
          filter: ["in", ["get", "class"], ["literal", ["city", "town"]]],
          layout: {
            "text-field": textField,
            "text-font": ["Open Sans Regular"],
            "text-size": ["interpolate", ["linear"], ["zoom"], 4, 11, 10, 16],
          },
          paint: {
            "text-color": "#ffffff",
            "text-halo-color": "#000000",
            "text-halo-width": 2,
          },
        },
        {
          id: "sat-label-place-major",
          type: "symbol",
          source: sourceId,
          "source-layer": "place",
          minzoom: 0,
          filter: [
            "in",
            ["get", "class"],
            ["literal", ["country", "state", "province"]],
          ],
          layout: {
            "text-field": textField,
            "text-font": ["Open Sans Regular"],
            "text-size": ["interpolate", ["linear"], ["zoom"], 2, 11, 6, 15],
          },
          paint: {
            "text-color": "#f8fafc",
            "text-halo-color": "#000000",
            "text-halo-width": 2,
          },
        },
      );
    }

    return layers as unknown as LayerSpecification[];
  }

  for (const id of layerIds) {
    if (
      /place|label|name|city|town|village|poi|road|street/.test(
        id.toLowerCase(),
      )
    ) {
      layers.push({
        id: `sat-auto-label-${id}`,
        type: "symbol",
        source: sourceId,
        "source-layer": id,
        layout: {
          "text-field": textField,
          "text-font": ["Open Sans Regular"],
          "text-size": 12,
        },
        paint: {
          "text-color": "#ffffff",
          "text-halo-color": "#000000",
          "text-halo-width": 1.8,
        },
      });
    }
  }

  return layers as unknown as LayerSpecification[];
}
