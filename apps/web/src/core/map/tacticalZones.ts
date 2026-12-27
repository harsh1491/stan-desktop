export const ZONE_COLOR_CODES = ["R", "Y", "G"] as const;
export type ZoneColorCode = (typeof ZONE_COLOR_CODES)[number];

export interface ZoneColorStyle {
  readonly code: ZoneColorCode;
  readonly label: string;
  readonly fill: string;
  readonly ownBorder: string;
  readonly receivedBorder: string;
}

export const RECEIVED_ZONE_BORDER = "#3b82f6";

export const ZONE_STYLES: Readonly<Record<ZoneColorCode, ZoneColorStyle>> = {
  R: {
    code: "R",
    label: "Red",
    fill: "#ef4444",
    ownBorder: "#dc2626",
    receivedBorder: RECEIVED_ZONE_BORDER,
  },
  Y: {
    code: "Y",
    label: "Yellow",
    fill: "#eab308",
    ownBorder: "#ca8a04",
    receivedBorder: RECEIVED_ZONE_BORDER,
  },
  G: {
    code: "G",
    label: "Green",
    fill: "#22c55e",
    ownBorder: "#16a34a",
    receivedBorder: RECEIVED_ZONE_BORDER,
  },
};

export const MIN_ZONE_RADIUS_METERS = 10;
export const MAX_ZONE_RADIUS_METERS = 500_000;
/** Covers 4-decimal rounding (~11 m) while avoiding deleting unrelated nearby zones. */
export const ZONE_DELETE_TOLERANCE_METERS = 30;

export interface TacticalZone {
  readonly id: string;
  readonly lat: number;
  readonly lon: number;
  readonly radius: number;
  readonly color: ZoneColorCode;
  readonly timestamp: number;
  readonly creatorNodeNum: number;
  readonly isOwn: boolean;
}

export interface ZoneSourceMessage {
  readonly id: number;
  readonly from: number;
  readonly text: string;
  readonly timeMs: number;
}

export type ParsedZoneCommand =
  | {
      readonly kind: "add";
      readonly lat: number;
      readonly lon: number;
      readonly radius: number;
      readonly color: ZoneColorCode;
      readonly timestamp?: number;
    }
  | {
      readonly kind: "delete";
      readonly lat: number;
      readonly lon: number;
    };

export interface ZoneFeature {
  readonly type: "Feature";
  readonly properties: {
    readonly id: string;
    readonly color: ZoneColorCode;
    readonly fillColor: string;
    readonly borderColor: string;
    readonly isOwn: boolean;
  };
  readonly geometry: {
    readonly type: "Polygon";
    readonly coordinates: Array<Array<[number, number]>>;
  };
}

export interface ZoneFeatureCollection {
  readonly type: "FeatureCollection";
  readonly features: ZoneFeature[];
}

export const formatCoord = (value: number): string => value.toFixed(4);

export const formatRadius = (meters: number): string =>
  meters >= 1000
    ? `${(meters / 1000).toFixed(2)} km`
    : `${Math.round(meters)} m`;

export const formatZoneCommand = (
  lat: number,
  lon: number,
  radiusMeters: number,
  color: ZoneColorCode,
  timestamp: number = Date.now(),
): string =>
  `Z:${formatCoord(lat)},${formatCoord(lon)},${radiusMeters.toFixed(1)},${color},${Math.round(timestamp)}`;

export const formatZoneDeleteCommand = (lat: number, lon: number): string =>
  `ZX:${formatCoord(lat)},${formatCoord(lon)}`;

const isValidLatLon = (lat: number, lon: number): boolean =>
  Number.isFinite(lat) &&
  Number.isFinite(lon) &&
  lat >= -90 &&
  lat <= 90 &&
  lon >= -180 &&
  lon <= 180;

export const isZoneCommandText = (text: string): boolean =>
  parseZoneCommand(text) !== null;

export const parseZoneCommand = (rawText: string): ParsedZoneCommand | null => {
  const trimmed = rawText.trim();
  const upper = trimmed.toUpperCase();

  if (upper.startsWith("ZX:")) {
    const parts = trimmed
      .slice(3)
      .split(",")
      .map((part) => part.trim());
    if (parts.length !== 2) return null;
    const latStr = parts[0];
    const lonStr = parts[1];
    if (!latStr || !lonStr) return null;
    const lat = Number(latStr);
    const lon = Number(lonStr);
    if (!isValidLatLon(lat, lon)) return null;
    return { kind: "delete", lat, lon };
  }

  if (upper.startsWith("Z:")) {
    const parts = trimmed
      .slice(2)
      .split(",")
      .map((part) => part.trim());
    if (parts.length < 4 || parts.length > 5) return null;
    const latStr = parts[0];
    const lonStr = parts[1];
    const radiusStr = parts[2];
    const colorStr = parts[3]?.toUpperCase();
    const tsStr = parts[4];
    if (!latStr || !lonStr || !radiusStr || !colorStr) return null;

    const lat = Number(latStr);
    const lon = Number(lonStr);
    const radius = Number(radiusStr);
    if (!isValidLatLon(lat, lon)) return null;
    if (
      !Number.isFinite(radius) ||
      radius <= 0 ||
      radius > MAX_ZONE_RADIUS_METERS
    ) {
      return null;
    }
    if (colorStr !== "R" && colorStr !== "Y" && colorStr !== "G") return null;

    if (tsStr !== undefined && tsStr.length > 0) {
      const ts = Number(tsStr);
      if (!Number.isFinite(ts) || ts <= 0) return null;
      return {
        kind: "add",
        lat,
        lon,
        radius,
        color: colorStr,
        timestamp: Math.round(ts),
      };
    }

    return { kind: "add", lat, lon, radius, color: colorStr };
  }

  return null;
};

const EARTH_RADIUS_METERS = 6_371_000;
const DEG_TO_RAD = Math.PI / 180;
const RAD_TO_DEG = 180 / Math.PI;

export const haversineMeters = (
  lat1: number,
  lon1: number,
  lat2: number,
  lon2: number,
): number => {
  const dLat = (lat2 - lat1) * DEG_TO_RAD;
  const dLon = (lon2 - lon1) * DEG_TO_RAD;
  const rLat1 = lat1 * DEG_TO_RAD;
  const rLat2 = lat2 * DEG_TO_RAD;
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(rLat1) * Math.cos(rLat2) * Math.sin(dLon / 2) ** 2;
  return 2 * EARTH_RADIUS_METERS * Math.asin(Math.min(1, Math.sqrt(a)));
};

/** Generates a closed [lon, lat] spherical circle ring for MapLibre polygons. */
export const createCircleRing = (
  lat: number,
  lon: number,
  radiusMeters: number,
  steps = 64,
): Array<[number, number]> => {
  const angularDistance = radiusMeters / EARTH_RADIUS_METERS;
  const latRad = lat * DEG_TO_RAD;
  const lonRad = lon * DEG_TO_RAD;
  const sinLat = Math.sin(latRad);
  const cosLat = Math.cos(latRad);
  const sinDist = Math.sin(angularDistance);
  const cosDist = Math.cos(angularDistance);

  const ring: Array<[number, number]> = [];
  for (let i = 0; i < steps; i++) {
    const bearing = (2 * Math.PI * i) / steps;
    const destLat = Math.asin(
      sinLat * cosDist + cosLat * sinDist * Math.cos(bearing),
    );
    const destLon =
      lonRad +
      Math.atan2(
        Math.sin(bearing) * sinDist * cosLat,
        cosDist - sinLat * Math.sin(destLat),
      );
    ring.push([destLon * RAD_TO_DEG, destLat * RAD_TO_DEG]);
  }
  const first = ring[0];
  if (first) {
    ring.push([first[0], first[1]]);
  }
  return ring;
};

export const deriveZonesFromMessages = (
  messages: readonly ZoneSourceMessage[],
  myNodeNum: number | undefined,
): TacticalZone[] => {
  const sorted = [...messages].sort(
    (a, b) => a.timeMs - b.timeMs || a.id - b.id,
  );
  const active: TacticalZone[] = [];

  for (const msg of sorted) {
    const cmd = parseZoneCommand(msg.text);
    if (!cmd) continue;

    if (cmd.kind === "add") {
      const timestamp = cmd.timestamp ?? msg.timeMs;
      const id = `${msg.from}:${timestamp}:${formatCoord(cmd.lat)},${formatCoord(cmd.lon)}`;
      if (active.some((z) => z.id === id)) continue;
      active.push({
        id,
        lat: cmd.lat,
        lon: cmd.lon,
        radius: cmd.radius,
        color: cmd.color,
        timestamp,
        creatorNodeNum: msg.from,
        isOwn: myNodeNum !== undefined && msg.from === myNodeNum,
      });
      continue;
    }

    // Only the creator's ZX: command can remove that creator's zone(s).
    for (let i = active.length - 1; i >= 0; i--) {
      const zone = active[i];
      if (!zone || zone.creatorNodeNum !== msg.from) continue;
      if (
        haversineMeters(zone.lat, zone.lon, cmd.lat, cmd.lon) <=
        ZONE_DELETE_TOLERANCE_METERS
      ) {
        active.splice(i, 1);
      }
    }
  }

  return active;
};

/**
 * Returns the best zone containing (lat, lon). When zones overlap, prefer the
 * operator's own smallest zone so a peer zone never blocks deleting yours.
 */
export const findZoneAtPoint = (
  zones: readonly TacticalZone[],
  lat: number,
  lon: number,
): TacticalZone | undefined => {
  const hits = zones.filter(
    (zone) => haversineMeters(zone.lat, zone.lon, lat, lon) <= zone.radius,
  );
  if (hits.length === 0) return undefined;

  const ownHits = hits
    .filter((zone) => zone.isOwn)
    .sort((a, b) => a.radius - b.radius);
  if (ownHits[0]) return ownHits[0];

  return [...hits].sort((a, b) => a.radius - b.radius)[0];
};

export const zonesToFeatureCollection = (
  zones: readonly TacticalZone[],
): ZoneFeatureCollection => ({
  type: "FeatureCollection",
  features: zones.map((zone) => {
    const style = ZONE_STYLES[zone.color];
    return {
      type: "Feature",
      properties: {
        id: zone.id,
        color: zone.color,
        fillColor: style.fill,
        borderColor: zone.isOwn ? style.ownBorder : style.receivedBorder,
        isOwn: zone.isOwn,
      },
      geometry: {
        type: "Polygon",
        coordinates: [createCircleRing(zone.lat, zone.lon, zone.radius)],
      },
    };
  }),
});

export const previewCircleFeatureCollection = (
  lat: number,
  lon: number,
  radiusMeters: number,
): ZoneFeatureCollection => ({
  type: "FeatureCollection",
  features: [
    {
      type: "Feature",
      properties: {
        id: "preview",
        color: "G",
        fillColor: "#22c55e",
        borderColor: "#ffffff",
        isOwn: true,
      },
      geometry: {
        type: "Polygon",
        coordinates: [createCircleRing(lat, lon, Math.max(radiusMeters, 1))],
      },
    },
  ],
});
