import {
  previewCircleFeatureCollection,
  type TacticalZone,
  zonesToFeatureCollection,
} from "@core/map/tacticalZones.ts";
import { useMemo } from "react";
import { Layer, Source } from "react-map-gl/maplibre";

export interface DraftZone {
  readonly lat: number;
  readonly lon: number;
  readonly radius: number;
}

export interface ZonesLayerProps {
  id: string;
  zones: readonly TacticalZone[];
  preview?: DraftZone | null;
}

/**
 * Renders shared tactical zone circles (transparent fill with matching border
 * for zones you created, blue border for zones received from other nodes) plus
 * the active dashed preview circle while drawing or selecting a color.
 */
export const ZonesLayer = ({ id, zones, preview = null }: ZonesLayerProps) => {
  const zoneData = useMemo(() => zonesToFeatureCollection(zones), [zones]);
  const previewData = useMemo(
    () =>
      preview && preview.radius > 0
        ? previewCircleFeatureCollection(
            preview.lat,
            preview.lon,
            preview.radius,
          )
        : null,
    [preview],
  );

  return (
    <>
      <Source id={id} type="geojson" data={zoneData}>
        <Layer
          id={`${id}-fill`}
          type="fill"
          paint={{
            "fill-color": ["get", "fillColor"],
            "fill-opacity": 0.45,
          }}
        />
        <Layer
          id={`${id}-border`}
          type="line"
          paint={{
            "line-color": ["get", "borderColor"],
            "line-width": ["case", ["get", "isOwn"], 2.5, 3.5],
            "line-opacity": 0.95,
          }}
        />
      </Source>

      {previewData ? (
        <Source id={`${id}-preview`} type="geojson" data={previewData}>
          <Layer
            id={`${id}-preview-fill`}
            type="fill"
            paint={{
              "fill-color": "#22c55e",
              "fill-opacity": 0.3,
            }}
          />
          <Layer
            id={`${id}-preview-border`}
            type="line"
            paint={{
              "line-color": "#ffffff",
              "line-width": 2.5,
              "line-dasharray": [3, 2],
            }}
          />
        </Source>
      ) : null}
    </>
  );
};
