import type { Protobuf } from "@core/protobuf.ts";
import { formatNodeId } from "@core/utils/nodeIdentity.ts";
import { recordMissionEvent } from "./missionRecorderStore.ts";

const BROADCAST_NUM = 0xffffffff;

export interface MissionPacketMeta {
  readonly id: number;
  readonly rxTime: Date;
  readonly type: "broadcast" | "direct";
  readonly from: number;
  readonly to: number;
  readonly channel: number;
  readonly rxSnr?: number;
  readonly rxRssi?: number;
}

function destLabel(to: number, type: "broadcast" | "direct"): string {
  if (type === "broadcast" || to >>> 0 === BROADCAST_NUM) {
    return "BROADCAST";
  }
  return formatNodeId(to);
}

const TACTICAL_PREFIXES = [
  "Z:",
  "ZX:",
  "UT:",
  "WIPE:",
  "DRONE:",
  "RF:",
] as const;

function detectTacticalPrefix(text: string): string | undefined {
  const upper = text.trimStart().toUpperCase();
  return TACTICAL_PREFIXES.find((prefix) => upper.startsWith(prefix));
}

export function recordIncomingText(
  packet: MissionPacketMeta & { readonly data: string },
): void {
  const prefix = detectTacticalPrefix(packet.data);
  recordMissionEvent({
    timestamp: packet.rxTime.getTime(),
    category: "TEXT_MESSAGE_APP",
    sourceId: formatNodeId(packet.from),
    destinationId: destLabel(packet.to, packet.type),
    channel: packet.channel,
    packetId: packet.id,
    snr: packet.rxSnr,
    rssi: packet.rxRssi,
    payload: packet.data,
    extraFields: {
      direction: "incoming",
      ...(prefix ? { tactical_prefix: prefix.slice(0, -1) } : {}),
    },
  });
}

export function recordOutgoingText(message: {
  readonly id: number;
  readonly from: number;
  readonly to: number;
  readonly channel: number;
  readonly rxTime: Date;
  readonly type: "broadcast" | "direct";
  readonly text: string;
}): void {
  const prefix = detectTacticalPrefix(message.text);
  recordMissionEvent({
    timestamp: message.rxTime.getTime(),
    category: "TEXT_MESSAGE_APP",
    sourceId: formatNodeId(message.from),
    destinationId: destLabel(message.to, message.type),
    channel: message.channel,
    packetId: message.id,
    payload: message.text,
    extraFields: {
      direction: "outgoing",
      ...(prefix ? { tactical_prefix: prefix.slice(0, -1) } : {}),
    },
  });
}

export function recordIncomingPosition(
  meta: MissionPacketMeta,
  position: Protobuf.Mesh.Position,
): void {
  const lat =
    position.latitudeI !== undefined ? position.latitudeI / 1e7 : undefined;
  const lon =
    position.longitudeI !== undefined ? position.longitudeI / 1e7 : undefined;
  const alt = position.altitude;

  recordMissionEvent({
    timestamp: meta.rxTime.getTime(),
    category: "POSITION_APP",
    sourceId: formatNodeId(meta.from),
    destinationId: destLabel(meta.to, meta.type),
    channel: meta.channel,
    packetId: meta.id,
    latitude: lat,
    longitude: lon,
    altitude: alt,
    snr: meta.rxSnr,
    rssi: meta.rxRssi,
    payload:
      lat !== undefined && lon !== undefined
        ? `${lat.toFixed(6)},${lon.toFixed(6)}${alt !== undefined ? `,${alt}m` : ""}`
        : "",
    extraFields: {
      sats_in_view: position.satsInView,
      ground_speed: position.groundSpeed,
      ground_track: position.groundTrack,
      precision_bits: position.precisionBits,
      position_time: position.time,
    },
  });
}

export function recordIncomingTelemetry(
  meta: MissionPacketMeta,
  telemetry: Protobuf.Telemetry.Telemetry,
): void {
  const variantCase = telemetry.variant.case;
  const variantValue =
    telemetry.variant.case === undefined ? undefined : telemetry.variant.value;
  const deviceMetrics =
    telemetry.variant.case === "deviceMetrics"
      ? telemetry.variant.value
      : undefined;

  let payload = "";
  try {
    payload = JSON.stringify(
      { variant: variantCase ?? "unknown", data: variantValue ?? null },
      (_key, value: unknown) =>
        typeof value === "bigint" ? value.toString() : value,
    );
  } catch {
    payload = variantCase ?? "telemetry";
  }

  recordMissionEvent({
    timestamp: meta.rxTime.getTime(),
    category: "TELEMETRY_APP",
    sourceId: formatNodeId(meta.from),
    destinationId: destLabel(meta.to, meta.type),
    channel: meta.channel,
    packetId: meta.id,
    batteryLevel: deviceMetrics?.batteryLevel,
    voltage: deviceMetrics?.voltage,
    snr: meta.rxSnr,
    rssi: meta.rxRssi,
    payload,
    extraFields: {
      variant: variantCase ?? "unknown",
      channel_utilization: deviceMetrics?.channelUtilization,
      air_util_tx: deviceMetrics?.airUtilTx,
      uptime_seconds: deviceMetrics?.uptimeSeconds,
    },
  });
}
