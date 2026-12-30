import { AppLogo } from "@components/AppLogo.tsx";
import { useAccessRole } from "@core/auth/accessStore.ts";
import { MapControls } from "@components/Map/MapControls.tsx";
import { MeshMap } from "@components/Map/MeshMap.tsx";
import { NodePins } from "@components/Map/NodePins.tsx";
import { UnitActionPopup } from "@components/Map/UnitActionPopup.tsx";
import { ZoneColorPicker } from "@components/Map/ZoneColorPicker.tsx";
import {
  ZoneControls,
  type ZoneToolMode,
} from "@components/Map/ZoneControls.tsx";
import { type DraftZone, ZonesLayer } from "@components/Map/ZonesLayer.tsx";
import { NodeResponseDialogs } from "@components/Nodes/NodeResponseDialogs.tsx";
import { useNodeLabels } from "@components/Nodes/useNodeLabels.ts";
import { useNodeRows } from "@components/Nodes/useNodeRows.ts";
import { HeatmapLayer } from "@components/PageComponents/Map/Layers/HeatmapLayer.tsx";
import {
  generatePrecisionCircles,
  PrecisionLayer,
  SourcePrecisionCircles,
} from "@components/PageComponents/Map/Layers/PrecisionLayer.tsx";
import {
  SNRLayer,
  SNRTooltip,
  type SNRTooltipProps,
} from "@components/PageComponents/Map/Layers/SNRLayer.tsx";
import { WaypointLayer } from "@components/PageComponents/Map/Layers/WaypointLayer.tsx";
import type { PopupState } from "@components/PageComponents/Map/Popups/PopupWrapper.tsx";
import { ShellPage } from "@components/Shell/ShellPage.tsx";
import { Button } from "@components/UI/Button.tsx";
import { ConfirmDialog } from "@components/UI/ConfirmDialog.tsx";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@components/UI/Popover.tsx";
import { useIsMobile } from "@core/hooks/useIsMobile.ts";
import { useMapFitting } from "@core/hooks/useMapFitting.ts";
import { useTheme } from "@core/hooks/useTheme.ts";
import { useToast } from "@core/hooks/useToast.ts";
import {
  useActiveClient,
  useMessagingActions,
  useThread,
} from "@core/kmp/hooks";
import { createLogger } from "@core/log.ts";
import {
  buildBlankStyle,
  buildOfflineRasterStyle,
  buildOfflineVectorStyle,
  ensureMbtilesProtocol,
  ONLINE_SATELLITE_STYLE,
  ONLINE_STREET_STYLE,
} from "@core/map/mbtilesProtocol.ts";
import {
  type MbtilesMetadata,
  MbtilesReader,
} from "@core/map/mbtilesReader.ts";
import {
  clearOfflineArchive,
  ensureOfflineGlyphsProbed,
  type LoadedArchive,
  setOfflineArchive,
  setOfflineMapLayerMode,
  setOfflineMapNetworkMode,
  useOfflineMapStore,
} from "@core/map/offlineMapStore.ts";
import {
  deriveZonesFromMessages,
  findZoneAtPoint,
  formatCoord,
  formatRadius,
  formatZoneCommand,
  formatZoneDeleteCommand,
  haversineMeters,
  MAX_ZONE_RADIUS_METERS,
  MIN_ZONE_RADIUS_METERS,
  type TacticalZone,
  ZONE_STYLES,
  type ZoneColorCode,
} from "@core/map/tacticalZones.ts";
import {
  derivePins,
  nodeAtLngLat,
  pinLabelsAtZoom,
} from "@core/nodes/mapPins.ts";
import {
  type MapView,
  MOBILE_FIT_PADDING,
  NODE_FOCUS_ZOOM,
  viewFromRouteParams,
} from "@core/nodes/mapView.ts";
import { Types } from "@core/protobuf.ts";
import type { ConversationKey } from "@core/storage/types.ts";
import { useAppStore } from "@core/stores";
import { cn } from "@core/utils/cn.ts";
import { hasPos } from "@core/utils/geo.ts";
import { useParams } from "@tanstack/react-router";
import { Result } from "better-result";
import {
  DatabaseIcon,
  GlobeIcon,
  MapIcon,
  RotateCwIcon,
  UploadIcon,
  WifiIcon,
  WifiOffIcon,
  XIcon,
} from "lucide-react";
import type { StyleSpecification } from "maplibre-gl";
import {
  type ChangeEvent,
  type PointerEvent as ReactPointerEvent,
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from "react";
import { useTranslation } from "react-i18next";
import {
  type MapLayerMouseEvent,
  Marker,
  useMap,
  type ViewStateChangeEvent,
} from "react-map-gl/maplibre";

const log = createLogger("MapPage");

const PRIMARY_CHANNEL_KEY: ConversationKey = {
  kind: "channel",
  channel: Types.ChannelNumber.Primary,
};

interface UserLocation {
  lng: number;
  lat: number;
  accuracy: number;
}

const textProp = (value: unknown): string | undefined =>
  typeof value === "string" && value.length > 0 ? value : undefined;

const numberProp = (value: unknown): number | undefined => {
  const n = typeof value === "number" ? value : Number(value);
  return Number.isFinite(n) ? n : undefined;
};

const MapPage = () => {
  const { t } = useTranslation("map");
  const { theme } = useTheme();
  const { toast } = useToast();
  const isMobile = useIsMobile();
  const client = useActiveClient();
  const connected = client !== undefined;
  const actions = useMessagingActions();
  const { messages: primaryMessages, loadOlder: loadOlderPrimary } =
    useThread(PRIMARY_CHANNEL_KEY);
  const { rows, sources, myNodeNum, now } = useNodeRows();
  const labels = useNodeLabels(now);
  const { default: mapRef } = useMap();

  const { focusLngLat } = useMapFitting(mapRef, MOBILE_FIT_PADDING);

  // Persistent session state: survives switching between Map, Nodes, Messages, etc.
  const { networkMode, layerMode, vectorArchive, rasterArchive, glyphsUrl } =
    useOfflineMapStore();

  const [loadMenuOpen, setLoadMenuOpen] = useState(false);
  const [loadingFile, setLoadingFile] = useState(false);
  const [notice, setNotice] = useState<{
    text: string;
    isError?: boolean;
  } | null>(null);

  // Browser / phone GPS state
  const [userLocation, setUserLocation] = useState<UserLocation | null>(null);
  const [locating, setLocating] = useState(false);
  const mbtilesInputRef = useRef<HTMLInputElement>(null);

  const isViewOnly = useAccessRole() === "view";

  // Tactical zone drawing / deletion state
  const [zoneMode, setZoneMode] = useState<ZoneToolMode>("idle");
  const [draftZone, setDraftZone] = useState<DraftZone | null>(null);
  const [pendingZone, setPendingZone] = useState<DraftZone | null>(null);
  const [pendingDeleteZone, setPendingDeleteZone] =
    useState<TacticalZone | null>(null);
  const [sendingZone, setSendingZone] = useState(false);
  const activePointerIdRef = useRef<number | null>(null);
  const drawCenterRef = useRef<{ lat: number; lon: number } | null>(null);
  const loadedZonesClientRef = useRef<unknown>(null);

  // Load older Primary channel messages once per connection so existing zones appear
  useEffect(() => {
    if (!client || loadedZonesClientRef.current === client) return;
    loadedZonesClientRef.current = client;
    void loadOlderPrimary(200);
  }, [client, loadOlderPrimary]);

  const zoneSourceMessages = useMemo(
    () =>
      primaryMessages.map((entry) => ({
        id: entry.message.id,
        from:
          entry.outgoing && myNodeNum !== undefined
            ? myNodeNum
            : entry.message.from,
        text: entry.message.text,
        timeMs: entry.message.rxTime.getTime(),
      })),
    [primaryMessages, myNodeNum],
  );

  const zones = useMemo(
    () => deriveZonesFromMessages(zoneSourceMessages, myNodeNum),
    [zoneSourceMessages, myNodeNum],
  );

  // Clear interactive map state if role drops to View mode
  useEffect(() => {
    if (!isViewOnly) return;
    activePointerIdRef.current = null;
    drawCenterRef.current = null;
    setDraftZone(null);
    setPendingZone(null);
    setPendingDeleteZone(null);
    setZoneMode("idle");
    setPicked(null);
  }, [isViewOnly]);

  // Escape cancels zone drawing, color picker, or delete mode
  useEffect(() => {
    if (zoneMode === "idle" && !pendingZone && !pendingDeleteZone) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        activePointerIdRef.current = null;
        drawCenterRef.current = null;
        setDraftZone(null);
        setPendingZone(null);
        setPendingDeleteZone(null);
        setZoneMode("idle");
      }
    };
    globalThis.addEventListener("keydown", onKeyDown);
    return () => globalThis.removeEventListener("keydown", onKeyDown);
  }, [zoneMode, pendingZone, pendingDeleteZone]);

  const filteredNodes = useMemo(
    () => sources.filter((node) => hasPos(node.position)),
    [sources],
  );
  const myNode = useMemo(
    () => sources.find((node) => node.num === myNodeNum),
    [sources, myNodeNum],
  );
  const rowsByNum = useMemo(
    () => new Map(rows.map((row) => [row.num, row])),
    [rows],
  );
  const placedRows = useMemo(() => {
    const nums = new Set(filteredNodes.map((node) => node.num));
    return rows.filter((row) => nums.has(row.num) && row.lngLat);
  }, [rows, filteredNodes]);

  const myRow = myNodeNum === undefined ? undefined : rowsByNum.get(myNodeNum);
  const myLng = myRow?.lngLat?.[0];
  const myLat = myRow?.lngLat?.[1];

  // Explicit /map/$long/$lat/$zoom links keep their target; otherwise start
  // directly on the connected node's coordinates on every visit to /map.
  const routeParams = useParams({ strict: false });
  const routeView = viewFromRouteParams(routeParams);
  const routeLng = routeView?.longitude;
  const routeLat = routeView?.latitude;
  const routeZoom = routeView?.zoom;
  const routeKey =
    routeLng !== undefined && routeLat !== undefined && routeZoom !== undefined
      ? `${routeLng},${routeLat},${routeZoom}`
      : "";
  const hasRouteView = routeKey.length > 0;

  const [initialView] = useState<MapView | undefined>(() =>
    routeView
      ? routeView
      : myLng !== undefined && myLat !== undefined
        ? { longitude: myLng, latitude: myLat, zoom: NODE_FOCUS_ZOOM }
        : undefined,
  );
  // Track centering per MapLibre map instance so switching pages always re-centers.
  const centeredForMapRef = useRef<unknown>(null);
  const userMovedRef = useRef(false);
  const [mapLoaded, setMapLoaded] = useState(false);
  const [zoomedIn, setZoomedIn] = useState(
    routeZoom !== undefined ? pinLabelsAtZoom(routeZoom) : true,
  );

  // Register protocol and probe optional local glyphs once; never dispose loaded
  // offline archives on unmount so they stay ready when switching pages.
  useEffect(() => {
    ensureMbtilesProtocol();
    ensureOfflineGlyphsProbed();
  }, []);

  // Center on my node immediately once this visit's map instance and coordinates exist.
  useEffect(() => {
    const map = mapRef?.getMap();
    if (!map || userMovedRef.current || centeredForMapRef.current === map) {
      return;
    }
    if (hasRouteView) {
      centeredForMapRef.current = map;
      return;
    }
    if (myLng === undefined || myLat === undefined) {
      return;
    }
    centeredForMapRef.current = map;
    map.jumpTo({
      center: [myLng, myLat],
      zoom: NODE_FOCUS_ZOOM,
    });
  }, [mapRef, mapLoaded, hasRouteView, myLng, myLat]);

  const showNotice = useCallback(
    (text: string, isError = false) => {
      setNotice({ text, isError });
      toast({
        title: isError ? "Map error" : "Map updated",
        description: text,
      });
    },
    [toast],
  );

  useEffect(() => {
    if (!notice || notice.isError) return;
    const id = globalThis.setTimeout(() => setNotice(null), 5000);
    return () => globalThis.clearTimeout(id);
  }, [notice]);

  const fitToMeta = useCallback(
    (meta: MbtilesMetadata) => {
      const map = mapRef?.getMap();
      if (!map) return;
      userMovedRef.current = true;
      centeredForMapRef.current = map;

      if (meta.bounds) {
        const [w, s, e, n] = meta.bounds;
        const isWorld = e - w > 300 && n - s > 140;
        if (!isWorld) {
          map.fitBounds(
            [
              [w, s],
              [e, n],
            ],
            {
              padding: isMobile ? 36 : 64,
              maxZoom: meta.maxzoom ?? 16,
              duration: 700,
            },
          );
          return;
        }
      }
      if (meta.center) {
        const [lng, lat, zoom] = meta.center;
        map.flyTo({ center: [lng, lat], zoom, duration: 700 });
      }
    },
    [mapRef, isMobile],
  );

  const handleMbtilesChange = useCallback(
    async (event: ChangeEvent<HTMLInputElement>) => {
      const file = event.target.files?.[0];
      event.target.value = "";
      if (!file) return;

      setLoadingFile(true);
      setLoadMenuOpen(false);
      try {
        const reader = await MbtilesReader.open(file);
        const kind = reader.metadata.kind;
        const archive: LoadedArchive = {
          fileName: file.name,
          meta: reader.metadata,
          reader,
          version: Date.now(),
        };

        setOfflineArchive(kind, archive);
        showNotice(
          kind === "vector"
            ? `Loaded street map: ${file.name}`
            : `Loaded satellite map: ${file.name}`,
        );
        fitToMeta(reader.metadata);
      } catch (err) {
        const message =
          err instanceof Error ? err.message : "Could not read .mbtiles file.";
        log.error("failed to open mbtiles", { error: message });
        showNotice(message, true);
      } finally {
        setLoadingFile(false);
      }
    },
    [fitToMeta, showNotice],
  );

  const activeStyle = useMemo<string | StyleSpecification>(() => {
    if (networkMode === "online") {
      return layerMode === "satellite"
        ? ONLINE_SATELLITE_STYLE
        : ONLINE_STREET_STYLE;
    }
    if (layerMode === "satellite") {
      return rasterArchive
        ? buildOfflineRasterStyle(
            rasterArchive.meta,
            rasterArchive.version,
            vectorArchive
              ? {
                  meta: vectorArchive.meta,
                  version: vectorArchive.version,
                  glyphsUrl,
                }
              : null,
          )
        : buildBlankStyle(theme === "dark");
    }
    return vectorArchive
      ? buildOfflineVectorStyle(
          vectorArchive.meta,
          vectorArchive.version,
          theme === "dark",
          glyphsUrl,
        )
      : buildBlankStyle(theme === "dark");
  }, [networkMode, layerMode, rasterArchive, vectorArchive, theme, glyphsUrl]);

  const offlineMissingState = useMemo(() => {
    if (networkMode !== "offline") return null;
    if (layerMode === "satellite" && !rasterArchive) {
      return {
        message: "No offline satellite .mbtiles loaded",
        actionLabel: "Load .mbtiles",
        onAction: () => mbtilesInputRef.current?.click(),
      };
    }
    if (layerMode === "street" && !vectorArchive) {
      return {
        message: "No offline street vector .mbtiles loaded",
        actionLabel: "Load .mbtiles",
        onAction: () => mbtilesInputRef.current?.click(),
      };
    }
    return null;
  }, [networkMode, layerMode, rasterArchive, vectorArchive]);

  const handleLocateMe = useCallback(() => {
    if (!("geolocation" in navigator)) {
      showNotice("Geolocation is not supported on this browser.", true);
      return;
    }
    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      (position) => {
        setLocating(false);
        const next: UserLocation = {
          lng: position.coords.longitude,
          lat: position.coords.latitude,
          accuracy: position.coords.accuracy,
        };
        setUserLocation(next);
        const map = mapRef?.getMap();
        userMovedRef.current = true;
        centeredForMapRef.current = map ?? null;
        if (map) {
          map.flyTo({
            center: [next.lng, next.lat],
            zoom: Math.max(map.getZoom(), 15),
            duration: 800,
          });
        }
        setNotice(null);
      },
      (err) => {
        setLocating(false);
        let msg = "Unable to determine your location.";
        if (err.code === err.PERMISSION_DENIED) {
          msg =
            "Location permission denied. Allow location access in browser settings.";
        } else if (err.code === err.POSITION_UNAVAILABLE) {
          msg = "Location signal is currently unavailable.";
        } else if (err.code === err.TIMEOUT) {
          msg = "Location request timed out. Try again.";
        }
        showNotice(msg, true);
      },
      {
        enableHighAccuracy: true,
        timeout: 15000,
        maximumAge: 10000,
      },
    );
  }, [mapRef, showNotice]);

  // Nodes & layer state
  const [picked, setPicked] = useState<number | null | undefined>();
  const [pickedForRoute, setPickedForRoute] = useState(routeKey);
  if (pickedForRoute !== routeKey) {
    setPickedForRoute(routeKey);
    setPicked(undefined);
  }
  const [expandedCluster, setExpandedCluster] = useState<string | undefined>();
  const [popupState, setPopupState] = useState<PopupState | undefined>();
  const mapLayers = useAppStore((s) => s.mapLayers);
  const { visibility, heatmapMode } = mapLayers;
  const [snrHover, setSnrHover] = useState<SNRTooltipProps>();

  const cancelZoneTools = useCallback(() => {
    activePointerIdRef.current = null;
    drawCenterRef.current = null;
    setDraftZone(null);
    setPendingZone(null);
    setPendingDeleteZone(null);
    setZoneMode("idle");
  }, []);

  const handleToggleDraw = useCallback(() => {
    if (isViewOnly) return;
    activePointerIdRef.current = null;
    drawCenterRef.current = null;
    setDraftZone(null);
    setPendingZone(null);
    setPendingDeleteZone(null);
    setPicked(null);
    setExpandedCluster(undefined);
    setZoneMode((current) => (current === "draw" ? "idle" : "draw"));
  }, [isViewOnly]);

  const handleToggleDelete = useCallback(() => {
    if (isViewOnly) return;
    activePointerIdRef.current = null;
    drawCenterRef.current = null;
    setDraftZone(null);
    setPendingZone(null);
    setPendingDeleteZone(null);
    setPicked(null);
    setExpandedCluster(undefined);
    setZoneMode((current) => (current === "delete" ? "idle" : "delete"));
  }, [isViewOnly]);

  const unprojectOverlayPoint = useCallback(
    (
      event: ReactPointerEvent<HTMLDivElement>,
    ): { lat: number; lon: number } | null => {
      const map = mapRef?.getMap();
      if (!map) return null;
      const rect = event.currentTarget.getBoundingClientRect();
      const lngLat = map.unproject([
        event.clientX - rect.left,
        event.clientY - rect.top,
      ]);
      return { lat: lngLat.lat, lon: lngLat.lng };
    },
    [mapRef],
  );

  const handleDrawPointerDown = useCallback(
    (event: ReactPointerEvent<HTMLDivElement>) => {
      if (event.pointerType === "mouse" && event.button !== 0) return;
      if (drawCenterRef.current) return;
      const point = unprojectOverlayPoint(event);
      if (!point) return;

      event.preventDefault();
      event.stopPropagation();
      event.currentTarget.setPointerCapture(event.pointerId);
      activePointerIdRef.current = event.pointerId;
      drawCenterRef.current = point;
      userMovedRef.current = true;
      centeredForMapRef.current = mapRef?.getMap() ?? null;
      setDraftZone({ lat: point.lat, lon: point.lon, radius: 0 });
    },
    [mapRef, unprojectOverlayPoint],
  );

  const handleDrawPointerMove = useCallback(
    (event: ReactPointerEvent<HTMLDivElement>) => {
      if (
        activePointerIdRef.current !== event.pointerId ||
        !drawCenterRef.current
      ) {
        return;
      }
      const point = unprojectOverlayPoint(event);
      if (!point) return;
      const center = drawCenterRef.current;
      const radius = Math.min(
        MAX_ZONE_RADIUS_METERS,
        haversineMeters(center.lat, center.lon, point.lat, point.lon),
      );
      setDraftZone({ lat: center.lat, lon: center.lon, radius });
    },
    [unprojectOverlayPoint],
  );

  const handleDrawPointerUp = useCallback(
    (event: ReactPointerEvent<HTMLDivElement>) => {
      if (
        activePointerIdRef.current !== event.pointerId ||
        !drawCenterRef.current
      ) {
        return;
      }
      if (event.currentTarget.hasPointerCapture(event.pointerId)) {
        event.currentTarget.releasePointerCapture(event.pointerId);
      }
      const center = drawCenterRef.current;
      const point = unprojectOverlayPoint(event);
      const radius = point
        ? Math.min(
            MAX_ZONE_RADIUS_METERS,
            haversineMeters(center.lat, center.lon, point.lat, point.lon),
          )
        : (draftZone?.radius ?? 0);

      activePointerIdRef.current = null;
      drawCenterRef.current = null;
      setDraftZone(null);

      if (radius < MIN_ZONE_RADIUS_METERS) {
        toast({
          title: "Zone too small",
          description: "Touch and drag outward to set the zone radius.",
        });
        return;
      }

      setPendingZone({ lat: center.lat, lon: center.lon, radius });
    },
    [draftZone?.radius, toast, unprojectOverlayPoint],
  );

  const handleDrawPointerCancel = useCallback(
    (event: ReactPointerEvent<HTMLDivElement>) => {
      if (activePointerIdRef.current !== event.pointerId) return;
      activePointerIdRef.current = null;
      drawCenterRef.current = null;
      setDraftZone(null);
    },
    [],
  );

  const handleSelectZoneColor = useCallback(
    async (color: ZoneColorCode) => {
      if (!pendingZone || sendingZone) return;
      if (!connected) {
        toast({
          title: "Radio not connected",
          description: "Connect a radio to create and broadcast zones.",
        });
        return;
      }

      const cmd = formatZoneCommand(
        pendingZone.lat,
        pendingZone.lon,
        pendingZone.radius,
        color,
        Date.now(),
      );
      setSendingZone(true);
      try {
        const result = await actions.sendText({
          text: cmd,
          destination: "broadcast",
          channel: Types.ChannelNumber.Primary,
        });
        if (Result.isError(result)) {
          toast({
            title: "Zone broadcast failed",
            description: "Could not broadcast the zone.",
          });
          return;
        }
        toast({
          title: "Zone created",
          description: "Sent to the mesh.",
        });
        cancelZoneTools();
      } finally {
        setSendingZone(false);
      }
    },
    [actions, cancelZoneTools, connected, pendingZone, sendingZone, toast],
  );

  const handleDeleteZone = useCallback(
    async (zone: TacticalZone) => {
      if (sendingZone) return;
      if (!connected) {
        toast({
          title: "Radio not connected",
          description: "Connect a radio to delete zones across the mesh.",
        });
        return;
      }

      const cmd = formatZoneDeleteCommand(zone.lat, zone.lon);
      setSendingZone(true);
      try {
        const result = await actions.sendText({
          text: cmd,
          destination: "broadcast",
          channel: Types.ChannelNumber.Primary,
        });
        if (Result.isError(result)) {
          toast({
            title: "Zone delete failed",
            description: "Could not broadcast the zone.",
          });
          return;
        }
        toast({
          title: "Zone deleted",
          description: "Sent to the mesh.",
        });
        setZoneMode("idle");
      } finally {
        setSendingZone(false);
      }
    },
    [actions, connected, sendingZone, toast],
  );

  const routeTargetNum = useMemo(
    () =>
      routeLng === undefined || routeLat === undefined
        ? undefined
        : nodeAtLngLat(placedRows, [routeLng, routeLat])?.num,
    [routeLng, routeLat, placedRows],
  );
  const selectedNum =
    picked === undefined ? routeTargetNum : (picked ?? undefined);

  const pinModel = useMemo(
    () =>
      derivePins(visibility.nodeMarkers ? placedRows : [], {
        myNodeNum,
        selectedNum,
        expandedCluster,
      }),
    [
      placedRows,
      visibility.nodeMarkers,
      myNodeNum,
      selectedNum,
      expandedCluster,
    ],
  );

  const selectedRow =
    selectedNum === undefined ? undefined : rowsByNum.get(selectedNum);
  const selectedNode = useMemo(
    () => filteredNodes.find((node) => node.num === selectedNum),
    [filteredNodes, selectedNum],
  );
  const selectedPrecision = useMemo(
    () => (selectedNode ? generatePrecisionCircles([selectedNode]) : undefined),
    [selectedNode],
  );

  const lastRouteKey = useRef(routeKey);
  useEffect(() => {
    if (
      !mapRef ||
      routeLng === undefined ||
      routeLat === undefined ||
      routeZoom === undefined ||
      lastRouteKey.current === routeKey
    ) {
      return;
    }
    lastRouteKey.current = routeKey;
    centeredForMapRef.current = mapRef.getMap();
    mapRef.easeTo({
      center: [routeLng, routeLat],
      zoom: routeZoom,
    });
  }, [mapRef, routeKey, routeLng, routeLat, routeZoom]);

  const handleMoveEnd = useCallback((event: ViewStateChangeEvent) => {
    setZoomedIn(pinLabelsAtZoom(event.viewState.zoom));
    if (event.originalEvent !== undefined) {
      userMovedRef.current = true;
      centeredForMapRef.current = event.target;
    }
  }, []);

  const selectNode = useCallback(
    (num: number) => {
      if (isViewOnly || zoneMode !== "idle") return;
      const row = rowsByNum.get(num);
      if (row?.lngLat) {
        userMovedRef.current = true;
        centeredForMapRef.current = mapRef?.getMap() ?? null;
        focusLngLat(row.lngLat);
      }
      // Open the Message / Interrogate / Emergency wipe popup only for other nodes.
      if (!row || row.isSelf) {
        setPicked(null);
        return;
      }
      setPicked(num);
    },
    [isViewOnly, rowsByNum, focusLngLat, mapRef, zoneMode],
  );

  const closeCard = useCallback(() => {
    setPicked(null);
    requestAnimationFrame(() => mapRef?.getCanvas().focus());
  }, [mapRef]);

  const onMapClick = useCallback(
    (event: MapLayerMouseEvent) => {
      if (!isViewOnly && zoneMode === "delete") {
        const target = findZoneAtPoint(
          zones,
          event.lngLat.lat,
          event.lngLat.lng,
        );
        if (!target) {
          toast({
            title: "No zone found",
            description: "Tap inside a zone you created to delete it.",
          });
          return;
        }
        if (!target.isOwn) {
          toast({
            title: "Cannot delete received zone",
            description: "Only the creator of this zone can delete it.",
          });
          return;
        }
        setPendingDeleteZone(target);
        return;
      }
      setExpandedCluster(undefined);
      setPicked(null);
    },
    [isViewOnly, toast, zoneMode, zones],
  );

  const snrLayerId = useId();
  const heatmapLayerId = useId();
  const precisionLayerId = useId();
  const zonesLayerId = useId();

  const onMouseMove = useCallback(
    (event: MapLayerMouseEvent) => {
      const feature = event.features?.[0];
      if (!feature) {
        setSnrHover(undefined);
        return;
      }
      const pos = { x: event.point.x, y: event.point.y };
      const props = feature.properties;
      const snr = numberProp(props.snr) ?? 0;
      const nameOf = (num: number | undefined) =>
        num === undefined ? undefined : rowsByNum.get(num)?.name;
      if (feature.layer.id === `${heatmapLayerId}-interaction`) {
        const num = numberProp(props.num);
        setSnrHover({
          pos,
          snr,
          from:
            textProp(props.name) ??
            textProp(props.shortName) ??
            nameOf(num) ??
            labels.notAvailable,
          to: undefined,
        });
        return;
      }
      setSnrHover({
        pos,
        snr,
        from: nameOf(numberProp(props.from)) ?? labels.notAvailable,
        to: nameOf(numberProp(props.to)) ?? labels.notAvailable,
      });
    },
    [heatmapLayerId, rowsByNum, labels.notAvailable],
  );

  const map = mapRef?.getMap();
  const controls = (
    <MapControls
      onZoomIn={() => map?.zoomIn()}
      onZoomOut={() => map?.zoomOut()}
      onLocate={handleLocateMe}
      locating={locating}
    />
  );

  const selectedCard =
    !isViewOnly && selectedRow && !selectedRow.isSelf ? (
      <UnitActionPopup
        key={selectedRow.num}
        row={selectedRow}
        connected={connected}
        onClose={closeCard}
      />
    ) : null;

  const selectedPin = pinModel.pins.find((pin) => pin.isSelected);
  const title = t("navigation.map", { ns: "ui" });
  const activePreview = pendingZone ?? draftZone;
  const showDrawOverlay = !isViewOnly && zoneMode === "draw" && !pendingZone;

  return (
    <ShellPage label={title} noPadding>
      <h1 className="sr-only">{title}</h1>
      <div className="relative min-h-0 flex-1 overflow-hidden">
        <input
          ref={mbtilesInputRef}
          type="file"
          className="hidden"
          onChange={(e) => void handleMbtilesChange(e)}
        />

        {/* Top-right controls: Online/Offline + Street/Satellite + Load Map */}
        <div className="absolute top-3 right-3 z-20 flex max-w-[calc(100%-1.5rem)] flex-wrap items-center justify-end gap-1.5">
          <div
            role="group"
            aria-label="Map mode"
            className="flex items-center rounded-lg border border-control bg-surface/95 p-0.5 shadow-floating backdrop-blur-sm"
          >
            <button
              type="button"
              aria-pressed={networkMode === "online"}
              onClick={() => setOfflineMapNetworkMode("online")}
              className={cn(
                "flex min-h-[34px] items-center gap-1.5 rounded-md px-2.5 text-xs font-semibold transition-colors",
                networkMode === "online"
                  ? "bg-accent text-on-accent"
                  : "text-secondary hover:bg-raised hover:text-primary",
              )}
            >
              <WifiIcon className="size-3.5" aria-hidden="true" />
              <span>Online</span>
            </button>
            <button
              type="button"
              aria-pressed={networkMode === "offline"}
              onClick={() => setOfflineMapNetworkMode("offline")}
              className={cn(
                "flex min-h-[34px] items-center gap-1.5 rounded-md px-2.5 text-xs font-semibold transition-colors",
                networkMode === "offline"
                  ? "bg-accent text-on-accent"
                  : "text-secondary hover:bg-raised hover:text-primary",
              )}
            >
              <WifiOffIcon className="size-3.5" aria-hidden="true" />
              <span>Offline</span>
            </button>
          </div>

          <div
            role="group"
            aria-label="Map layer"
            className="flex items-center rounded-lg border border-control bg-surface/95 p-0.5 shadow-floating backdrop-blur-sm"
          >
            <button
              type="button"
              aria-pressed={layerMode === "street"}
              onClick={() => setOfflineMapLayerMode("street")}
              className={cn(
                "flex min-h-[34px] items-center gap-1.5 rounded-md px-2.5 text-xs font-semibold transition-colors",
                layerMode === "street"
                  ? "bg-accent text-on-accent"
                  : "text-secondary hover:bg-raised hover:text-primary",
              )}
            >
              <MapIcon className="size-3.5" aria-hidden="true" />
              <span>Street</span>
            </button>
            <button
              type="button"
              aria-pressed={layerMode === "satellite"}
              onClick={() => setOfflineMapLayerMode("satellite")}
              className={cn(
                "flex min-h-[34px] items-center gap-1.5 rounded-md px-2.5 text-xs font-semibold transition-colors",
                layerMode === "satellite"
                  ? "bg-accent text-on-accent"
                  : "text-secondary hover:bg-raised hover:text-primary",
              )}
            >
              <GlobeIcon className="size-3.5" aria-hidden="true" />
              <span>Satellite</span>
            </button>
          </div>

          <Popover open={loadMenuOpen} onOpenChange={setLoadMenuOpen}>
            <PopoverTrigger asChild>
              <Button
                variant="secondary"
                size="sm"
                disabled={loadingFile}
                className="min-h-[38px] border border-control bg-surface/95 px-3 text-xs font-semibold shadow-floating backdrop-blur-sm hover:bg-raised"
                icon={
                  loadingFile ? (
                    <RotateCwIcon
                      className="size-3.5 animate-spin"
                      aria-hidden="true"
                    />
                  ) : (
                    <UploadIcon className="size-3.5" aria-hidden="true" />
                  )
                }
              >
                {loadingFile ? "Loading..." : "Load Map"}
              </Button>
            </PopoverTrigger>
            <PopoverContent
              align="end"
              sideOffset={6}
              className="w-[min(290px,calc(100vw-1.5rem))] rounded-panel border border-control bg-surface p-3 text-primary shadow-dialog"
            >
              <div className="flex flex-col gap-2.5">
                <div className="text-xs font-semibold tracking-wide text-muted uppercase">
                  Offline Map Files
                </div>
                <Button
                  variant="primary"
                  size="sm"
                  className="w-full justify-start"
                  icon={<DatabaseIcon className="size-4" aria-hidden="true" />}
                  onClick={() => mbtilesInputRef.current?.click()}
                >
                  Load .mbtiles map
                </Button>

                <div className="mt-1 flex flex-col gap-1.5 border-t border-subtle pt-2.5 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <span className="truncate text-muted">
                      Street:{" "}
                      <span className="text-primary">
                        {vectorArchive ? vectorArchive.fileName : "Not loaded"}
                      </span>
                    </span>
                    {vectorArchive ? (
                      <button
                        type="button"
                        aria-label="Unload street map"
                        onClick={() => clearOfflineArchive("vector")}
                        className="rounded p-0.5 text-muted hover:bg-raised hover:text-primary"
                      >
                        <XIcon className="size-3.5" />
                      </button>
                    ) : null}
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="truncate text-muted">
                      Satellite:{" "}
                      <span className="text-primary">
                        {rasterArchive ? rasterArchive.fileName : "Not loaded"}
                      </span>
                    </span>
                    {rasterArchive ? (
                      <button
                        type="button"
                        aria-label="Unload satellite map"
                        onClick={() => clearOfflineArchive("raster")}
                        className="rounded p-0.5 text-muted hover:bg-raised hover:text-primary"
                      >
                        <XIcon className="size-3.5" />
                      </button>
                    ) : null}
                  </div>
                </div>
                <p className="text-[11px] leading-snug text-muted">
                  Loaded maps stay active while you switch pages. Files stay
                  strictly on your device and stream via disk slices.
                </p>
              </div>
            </PopoverContent>
          </Popover>
        </div>

        {/* Active zone mode hint pill */}
        {!isViewOnly && zoneMode !== "idle" && !pendingZone ? (
          <div
            role="status"
            className="absolute top-28 right-3 left-3 z-20 mx-auto flex w-fit max-w-[calc(100%-1.5rem)] items-center gap-2 rounded-full border border-control bg-surface/95 px-3.5 py-1.5 text-xs font-medium text-primary shadow-floating backdrop-blur-sm md:top-3 md:right-auto md:left-3 md:mx-0"
          >
            <span
              aria-hidden="true"
              className={cn(
                "size-2 shrink-0 rounded-full",
                zoneMode === "delete" ? "bg-danger" : "bg-[#22c55e]",
              )}
            />
            <span>
              {zoneMode === "delete"
                ? "Tap inside your zone to delete it"
                : draftZone
                  ? `Release to choose color · Radius: ${formatRadius(draftZone.radius)}`
                  : connected
                    ? "Touch & drag on map to draw a zone"
                    : "Drag to preview (connect radio to broadcast)"}
            </span>
            <button
              type="button"
              onClick={cancelZoneTools}
              className="cursor-pointer rounded px-1.5 py-0.5 text-[11px] font-semibold text-muted hover:bg-raised hover:text-primary"
            >
              Cancel
            </button>
          </div>
        ) : null}

        {/* Inline notice pill */}
        {notice ? (
          <div
            role="status"
            className={cn(
              "absolute top-20 right-3 left-3 z-20 mx-auto flex max-w-md items-center justify-between gap-2 rounded-lg border px-3 py-2 text-xs shadow-floating md:top-16 md:right-3 md:left-auto md:mx-0",
              notice.isError
                ? "border-danger bg-surface text-danger"
                : "border-control bg-surface/95 text-primary backdrop-blur-sm",
            )}
          >
            <span className="min-w-0 leading-snug">{notice.text}</span>
            <button
              type="button"
              aria-label="Dismiss notice"
              onClick={() => setNotice(null)}
              className="shrink-0 rounded p-0.5 text-muted hover:bg-raised hover:text-primary"
            >
              <XIcon className="size-3.5" />
            </button>
          </div>
        ) : null}

        {/* Empty-offline helper chip */}
        {offlineMissingState ? (
          <div className="pointer-events-none absolute inset-x-3 bottom-24 z-10 flex justify-center md:bottom-8">
            <div className="pointer-events-auto flex max-w-md flex-wrap items-center justify-center gap-2.5 rounded-panel border border-control bg-surface/95 px-4 py-3 text-center text-xs text-primary shadow-dialog backdrop-blur-sm">
              <span className="text-secondary">
                {offlineMissingState.message}
              </span>
              <Button
                variant="primary"
                size="sm"
                icon={<UploadIcon className="size-3.5" aria-hidden="true" />}
                onClick={offlineMissingState.onAction}
              >
                {offlineMissingState.actionLabel}
              </Button>
            </div>
          </div>
        ) : null}

        {/* Bottom-left controls: Delete Zone (top), Make Zone (bottom) — hidden in View mode */}
        {!isViewOnly ? (
          <div className="absolute bottom-6 left-3 z-20">
            <ZoneControls
              mode={zoneMode}
              onToggleDraw={handleToggleDraw}
              onToggleDelete={handleToggleDelete}
            />
          </div>
        ) : null}

        {/* Bottom-right controls: active logo (left of My Location) + +, -, My Location */}
        <div className="pointer-events-none absolute right-3 bottom-20 z-20 flex items-end gap-2.5">
          <div className="pointer-events-none flex h-11 shrink-0 items-center justify-center rounded-lg border border-control bg-surface/85 px-2.5 shadow-floating backdrop-blur-sm select-none">
            <AppLogo className="h-7 w-auto max-w-[140px] object-contain" />
          </div>
          <div className="pointer-events-auto">{controls}</div>
        </div>

        {/* Drag-to-draw touch/mouse overlay (pauses map panning while drawing) */}
        {showDrawOverlay ? (
          <div
            aria-label="Drag to draw zone circle"
            onPointerDown={handleDrawPointerDown}
            onPointerMove={handleDrawPointerMove}
            onPointerUp={handleDrawPointerUp}
            onPointerCancel={handleDrawPointerCancel}
            className="absolute inset-0 z-15 cursor-crosshair touch-none"
          />
        ) : null}

        {/* Zone color picker shown after lifting finger / releasing mouse */}
        {pendingZone ? (
          <div className="pointer-events-none absolute inset-x-3 bottom-6 z-30 flex justify-center">
            <div className="pointer-events-auto w-full max-w-sm">
              <ZoneColorPicker
                radiusMeters={pendingZone.radius}
                sending={sendingZone}
                onSelect={(color) => void handleSelectZoneColor(color)}
                onCancel={cancelZoneTools}
              />
            </div>
          </div>
        ) : null}

        {/* Mobile bottom-docked popup for other nodes */}
        {isMobile && selectedCard ? (
          <div className="absolute inset-x-3 bottom-3 z-30">{selectedCard}</div>
        ) : null}

        <MeshMap
          mapStyle={activeStyle}
          initialView={initialView}
          onLoad={() => setMapLoaded(true)}
          onMoveEnd={handleMoveEnd}
          onMouseMove={onMouseMove}
          onClick={onMapClick}
          interactiveLayerIds={[snrLayerId, `${heatmapLayerId}-interaction`]}
        >
          <HeatmapLayer
            id={heatmapLayerId}
            filteredNodes={filteredNodes}
            isVisible={visibility.heatmap}
            mode={heatmapMode}
          />
          <SNRLayer
            id={snrLayerId}
            filteredNodes={filteredNodes}
            myNode={myNode}
            visibilityState={visibility}
          />
          <PrecisionLayer
            id={precisionLayerId}
            filteredNodes={filteredNodes}
            isVisible={visibility.positionPrecision}
          />
          {selectedPrecision && !visibility.positionPrecision ? (
            <SourcePrecisionCircles
              id={`${precisionLayerId}-selected`}
              data={selectedPrecision}
              isVisible
            />
          ) : null}
          <ZonesLayer id={zonesLayerId} zones={zones} preview={activePreview} />
          <WaypointLayer
            mapRef={mapRef}
            myNode={myNode}
            isVisible={visibility.waypoints}
            popupState={popupState}
            setPopupState={setPopupState}
          />
          <NodePins
            pins={pinModel.pins}
            stacks={pinModel.stacks}
            rowsByNum={rowsByNum}
            zoomedIn={zoomedIn}
            onSelect={selectNode}
            onExpandStack={setExpandedCluster}
          />
          {userLocation ? (
            <Marker
              longitude={userLocation.lng}
              latitude={userLocation.lat}
              anchor="center"
              style={{ zIndex: 5 }}
            >
              <div
                aria-label="Your current location"
                title={`Accuracy: ~${Math.round(userLocation.accuracy)} m`}
                className="relative flex size-6 items-center justify-center"
              >
                <span className="absolute size-6 animate-ping rounded-full bg-blue-500/40" />
                <span className="relative size-3.5 rounded-full border-2 border-white bg-blue-500 shadow-md" />
              </div>
            </Marker>
          ) : null}
          {!isMobile && selectedCard && selectedRow?.lngLat ? (
            <Marker
              longitude={selectedRow.lngLat[0]}
              latitude={selectedRow.lngLat[1]}
              anchor="top-left"
              offset={[
                (selectedPin?.offsetPx[0] ?? 0) + 26,
                (selectedPin?.offsetPx[1] ?? 0) - 18,
              ]}
              style={{ zIndex: 10 }}
              onClick={(event) => event.originalEvent.stopPropagation()}
            >
              {selectedCard}
            </Marker>
          ) : null}
          {snrHover ? (
            <SNRTooltip
              pos={snrHover.pos}
              snr={snrHover.snr}
              from={snrHover.from}
              to={snrHover.to}
            />
          ) : null}
        </MeshMap>
      </div>
      <ConfirmDialog
        open={pendingDeleteZone !== null}
        onOpenChange={(open) => {
          if (!open) {
            setPendingDeleteZone(null);
          }
        }}
        title="Delete zone?"
        description={
          pendingDeleteZone
            ? `Delete the ${ZONE_STYLES[pendingDeleteZone.color].label} zone (${formatRadius(pendingDeleteZone.radius)} at ${formatCoord(pendingDeleteZone.lat)}, ${formatCoord(pendingDeleteZone.lon)}) from your map and all nodes in the mesh?`
            : ""
        }
        confirmLabel="Delete Zone"
        tone="danger"
        onConfirm={() => {
          const target = pendingDeleteZone;
          setPendingDeleteZone(null);
          if (target) {
            void handleDeleteZone(target);
          }
        }}
      />
      <NodeResponseDialogs />
    </ShellPage>
  );
};

export default MapPage;
