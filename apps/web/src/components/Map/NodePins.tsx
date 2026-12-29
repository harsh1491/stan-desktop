import type { MapPin, MapStack } from "@core/nodes/mapPins.ts";
import type { NodeRow } from "@core/nodes/nodeRow.ts";
import { cn } from "@core/utils/cn.ts";
import {
  getUnitTypeUrl,
  useSelectedUnitType,
} from "@core/map/unitTypeStore.ts";
import { memo, useCallback, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Marker, type MarkerEvent } from "react-map-gl/maplibre";

const BASE_URL = import.meta.env.BASE_URL.endsWith("/")
  ? import.meta.env.BASE_URL
  : `${import.meta.env.BASE_URL}/`;
const SOLDIER_ICON_SRC = `${BASE_URL}soldier.png`;

/** Stops a marker click reaching the map, whose click clears the selection. */
const swallow = (event: MarkerEvent<MouseEvent>) => {
  event.originalEvent.stopPropagation();
};

/** Only primitives, so `memo` can skip pins whose node didn't change. */
interface PinProps {
  num: number;
  lng: number;
  lat: number;
  dx: number;
  dy: number;
  name: string;
  isSelf: boolean;
  isSelected: boolean;
  /** Not matching the list search: drawn faded. */
  dimmed: boolean;
  iconSrc: string;
  onSelect: (num: number) => void;
}

const Pin = memo(function Pin({
  num,
  lng,
  lat,
  dx,
  dy,
  name,
  isSelf,
  isSelected,
  dimmed,
  iconSrc,
  onSelect,
}: PinProps) {
  const ringBorder = isSelf ? "border-[#16d416]" : "border-[#2b7fff]";
  const [imgFailed, setImgFailed] = useState(false);

  useEffect(() => {
    setImgFailed(false);
  }, [iconSrc]);

  return (
    <Marker
      longitude={lng}
      latitude={lat}
      // Center-anchored on the circle itself; the floating label is absolute so
      // it never shifts the badge off the node's coordinate at any zoom level.
      anchor="center"
      offset={[dx, dy]}
      style={{ zIndex: isSelected ? 2 : isSelf ? 1 : 0 }}
      onClick={(event) => {
        swallow(event);
        onSelect(num);
      }}
    >
      {/* Out of the tab order: the node list is the keyboard path. */}
      <button
        type="button"
        tabIndex={-1}
        aria-label={name}
        aria-pressed={isSelected}
        className={cn(
          "relative flex size-11 cursor-pointer items-center justify-center rounded-full border-[3px] bg-white p-1 shadow-[0_2px_8px_rgba(0,0,0,0.55)] transition-transform",
          ringBorder,
          isSelected && "scale-110 ring-2 ring-white/90",
          dimmed && "opacity-40",
        )}
      >
        <span
          aria-hidden="true"
          className={cn(
            "absolute bottom-full left-1/2 mb-1.5 max-w-[200px] -translate-x-1/2 truncate whitespace-nowrap rounded-full border-[1.5px] bg-black px-2.5 py-0.5 text-[12px] leading-tight font-bold text-white shadow-md",
            ringBorder,
          )}
        >
          {name}
        </span>
        <img
          src={imgFailed ? SOLDIER_ICON_SRC : iconSrc}
          alt=""
          draggable={false}
          onError={() => {
            if (!imgFailed && iconSrc !== SOLDIER_ICON_SRC) {
              setImgFailed(true);
            }
          }}
          className="pointer-events-none size-full object-contain select-none"
        />
      </button>
    </Marker>
  );
});

interface StackProps {
  clusterKey: string;
  lng: number;
  lat: number;
  hiddenCount: number;
  onExpand: (key: string) => void;
}

const StackBadge = memo(function StackBadge({
  clusterKey,
  lng,
  lat,
  hiddenCount,
  onExpand,
}: StackProps) {
  const { t } = useTranslation("map");
  return (
    <Marker
      longitude={lng}
      latitude={lat}
      anchor="center"
      offset={[20, -20]}
      style={{ zIndex: 3 }}
      onClick={(event) => {
        swallow(event);
        onExpand(clusterKey);
      }}
    >
      <button
        type="button"
        tabIndex={-1}
        aria-label={t("pins.expandStack", { count: hiddenCount })}
        className="relative cursor-pointer rounded-full bg-accent px-2 py-0.5 pointer-coarse:touch-target text-meta font-bold text-on-accent shadow-floating"
      >
        +{hiddenCount}
      </button>
    </Marker>
  );
});

/** A callback whose identity never changes but always calls the latest `fn`. */
function useStableCallback<A extends unknown[]>(
  fn: (...args: A) => void,
): (...args: A) => void {
  const ref = useRef(fn);
  useEffect(() => {
    ref.current = fn;
  }, [fn]);
  return useCallback((...args: A) => ref.current(...args), []);
}

export interface NodePinsProps {
  pins: readonly MapPin[];
  stacks: readonly MapStack[];
  rowsByNum: ReadonlyMap<number, NodeRow>;
  /** Retained for caller compatibility; long-name pills are always visible. */
  zoomedIn: boolean;
  /** Nodes matching the list search; others are faded. All when undefined. */
  matchingNums?: ReadonlySet<number>;
  onSelect: (num: number) => void;
  onExpandStack: (key: string) => void;
}

/**
 * Soldier icon pins for nodes with a position, and "+N" badges on stacks.
 */
export const NodePins = ({
  pins,
  stacks,
  rowsByNum,
  matchingNums,
  onSelect,
  onExpandStack,
}: NodePinsProps) => {
  const select = useStableCallback(onSelect);
  const expand = useStableCallback(onExpandStack);
  const unitType = useSelectedUnitType();
  const selfIconSrc = getUnitTypeUrl(unitType);
  return (
    <>
      {pins.map((pin) => {
        const row = rowsByNum.get(pin.num);
        if (!row) {
          return null;
        }
        return (
          <Pin
            key={`${pin.clusterKey}-${pin.num}`}
            num={pin.num}
            lng={pin.lngLat[0]}
            lat={pin.lngLat[1]}
            dx={pin.offsetPx[0]}
            dy={pin.offsetPx[1]}
            name={row.name}
            isSelf={pin.isSelf}
            isSelected={pin.isSelected}
            dimmed={matchingNums !== undefined && !matchingNums.has(pin.num)}
            iconSrc={pin.isSelf ? selfIconSrc : SOLDIER_ICON_SRC}
            onSelect={select}
          />
        );
      })}
      {stacks.map((stack) => (
        <StackBadge
          key={`stack-${stack.clusterKey}`}
          clusterKey={stack.clusterKey}
          lng={stack.lngLat[0]}
          lat={stack.lngLat[1]}
          hiddenCount={stack.hiddenCount}
          onExpand={expand}
        />
      ))}
    </>
  );
};
