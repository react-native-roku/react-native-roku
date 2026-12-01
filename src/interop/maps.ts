import {
  forwardRef,
  type ForwardRefExoticComponent,
  type ReactNode,
  type RefAttributes,
} from "react";
import { Animated as LegacyAnimated } from "../animation/legacyAnimated";
import { RokuHostError } from "../scene/sceneGraph.types";
import { blankView, NO_ROKU_EQUIVALENT, type BlankViewProps } from "./noRokuEquivalent";

/**
 * `react-native-maps` on Roku. A Roku channel has no map view, so `MapView`
 * draws an empty view with its style and its children, and the markers,
 * polylines and other overlays inside it draw nothing. Nothing is located:
 * methods that would answer with a position on the map (`takeSnapshot`,
 * `pointForCoordinate`, `addressForCoordinate`) reject, because a made-up
 * position would send the app to the wrong place; commands that only move the
 * camera do nothing. Draw a static map image or an SVG instead, and show the
 * place name and address as text.
 */
export interface LatLng {
  latitude: number;
  longitude: number;
}
export interface Region extends LatLng {
  latitudeDelta: number;
  longitudeDelta: number;
}
export interface Camera {
  center: LatLng;
  pitch: number;
  heading: number;
  altitude?: number;
  zoom?: number;
}
export interface MapViewProps extends BlankViewProps {
  readonly initialRegion?: Region;
  readonly region?: Region;
  readonly provider?: string;
  readonly mapType?: string;
  readonly onMapReady?: () => void;
  readonly onRegionChange?: (region: Region) => void;
  readonly onRegionChangeComplete?: (region: Region) => void;
  readonly onPress?: (event: unknown) => void;
  readonly [prop: string]: unknown;
}
export const PROVIDER_DEFAULT: undefined = undefined;
export const PROVIDER_GOOGLE = "google";
export const MAP_TYPES = Object.freeze({
  STANDARD: "standard",
  SATELLITE: "satellite",
  HYBRID: "hybrid",
  TERRAIN: "terrain",
  NONE: "none",
  MUTEDSTANDARD: "mutedStandard",
  SATELLITE_FLYOVER: "satelliteFlyover",
  HYBRID_FLYOVER: "hybridFlyover",
} as const);

const nothing = (): void => undefined;
/** A request that needs a real map is refused; the app must not act on an invented answer. */
const noMap = (what: string) => (): Promise<never> =>
  Promise.reject(
    new RokuHostError(NO_ROKU_EQUIVALENT, `${what} needs a map, and Roku has no map view.`),
  );
const emptyCamera: Camera = { center: { latitude: 0, longitude: 0 }, pitch: 0, heading: 0 };
/** What a MapView ref exposes. The camera commands do nothing; the answers that need a map reject. */
export interface MapViewHandle {
  animateToRegion(region: Region, duration?: number): void;
  animateCamera(camera: Partial<Camera>, options?: { duration?: number }): void;
  setCamera(camera: Partial<Camera>): void;
  setRegion(region: Region): void;
  fitToElements(options?: unknown): void;
  fitToSuppliedMarkers(markers: string[], options?: unknown): void;
  fitToCoordinates(coordinates?: LatLng[], options?: unknown): void;
  setMapBoundaries(northEast: LatLng, southWest: LatLng): void;
  getCamera(): Promise<Camera>;
  takeSnapshot(options?: unknown): Promise<string>;
  addressForCoordinate(coordinate: LatLng): Promise<never>;
  pointForCoordinate(coordinate: LatLng): Promise<never>;
  coordinateForPoint(point: { x: number; y: number }): Promise<never>;
  getMarkersFrames(onlyVisible?: boolean): Promise<Record<string, never>>;
  setNativeProps(props: object): void;
}
const MapView = blankView<MapViewProps>(
  "react-native-maps",
  "Roku has no map view: draw a static map image or an SVG, and show the place name and address as text.",
  {
    withChildren: true,
    methods: (): MapViewHandle => ({
      animateToRegion: nothing,
      animateCamera: nothing,
      setCamera: nothing,
      setRegion: nothing,
      fitToElements: nothing,
      fitToSuppliedMarkers: nothing,
      fitToCoordinates: nothing,
      setMapBoundaries: nothing,
      getCamera: () => Promise.resolve(emptyCamera),
      takeSnapshot: noMap("takeSnapshot"),
      addressForCoordinate: noMap("addressForCoordinate"),
      pointForCoordinate: noMap("pointForCoordinate"),
      coordinateForPoint: noMap("coordinateForPoint"),
      getMarkersFrames: () => Promise.resolve({}),
      setNativeProps: nothing,
    }),
  },
);
export const Animated = MapView;

/** An overlay that belongs on a map: with no map it draws nothing. */
function overlay<
  P extends object = { readonly children?: ReactNode; readonly [prop: string]: unknown },
>(
  name: string,
  methods: () => object = () => ({}),
): ForwardRefExoticComponent<P & RefAttributes<unknown>> {
  const component = forwardRef<unknown, P>((_props, ref) => {
    if (typeof ref === "function") ref(methods());
    else if (ref) ref.current = methods();
    return null;
  });
  component.displayName = name;
  return component as ForwardRefExoticComponent<P & RefAttributes<unknown>>;
}
const markerMethods = () => ({
  showCallout: nothing,
  hideCallout: nothing,
  setCoordinates: nothing,
  redrawCallout: nothing,
  animateMarkerToCoordinate: nothing,
  redraw: nothing,
  setNativeProps: nothing,
});
export const Marker = Object.assign(overlay("Marker", markerMethods), {
  Animated: overlay("Marker.Animated", markerMethods),
});
export const MapMarker = Marker;
export const MarkerAnimated = Marker.Animated;
export const Overlay = Object.assign(overlay("Overlay"), { Animated: overlay("Overlay.Animated") });
export const MapOverlay = Overlay;
export const OverlayAnimated = Overlay.Animated;
export const Polyline = overlay("Polyline");
export const MapPolyline = Polyline;
export const Polygon = overlay("Polygon");
export const MapPolygon = Polygon;
export const Circle = overlay("Circle");
export const MapCircle = Circle;
export const Heatmap = overlay("Heatmap");
export const MapHeatmap = Heatmap;
export const UrlTile = overlay("UrlTile");
export const MapUrlTile = UrlTile;
export const WMSTile = overlay("WMSTile");
export const MapWMSTile = WMSTile;
export const LocalTile = overlay("LocalTile");
export const MapLocalTile = LocalTile;
export const Callout = overlay("Callout");
export const MapCallout = Callout;
export const CalloutSubview = overlay("CalloutSubview");
export const MapCalloutSubview = CalloutSubview;
export const Geojson = overlay("Geojson");

const REGION_KEYS = ["latitude", "longitude", "latitudeDelta", "longitudeDelta"] as const;
/**
 * A region whose four numbers animate, as in `react-native-maps`. It holds
 * `Animated.Value`s and drives them like any other; with no map nothing
 * follows them.
 */
export class AnimatedRegion {
  latitude: InstanceType<typeof LegacyAnimated.Value>;
  longitude: InstanceType<typeof LegacyAnimated.Value>;
  latitudeDelta: InstanceType<typeof LegacyAnimated.Value>;
  longitudeDelta: InstanceType<typeof LegacyAnimated.Value>;
  constructor(region: Partial<Region> = {}) {
    const value = (item: unknown) =>
      item instanceof LegacyAnimated.Value
        ? item
        : new LegacyAnimated.Value(typeof item === "number" ? item : 0);
    this.latitude = value(region.latitude);
    this.longitude = value(region.longitude);
    this.latitudeDelta = value(region.latitudeDelta);
    this.longitudeDelta = value(region.longitudeDelta);
  }
  setValue(region: Region): void {
    for (const key of REGION_KEYS) this[key].setValue(region[key]);
  }
  setOffset(region: Region): void {
    for (const key of REGION_KEYS) this[key].setOffset(region[key]);
  }
  flattenOffset(): void {
    for (const key of REGION_KEYS) this[key].flattenOffset();
  }
  stopAnimation(callback?: (region: Region) => void): void {
    for (const key of REGION_KEYS) this[key].stopAnimation();
    callback?.(this.__getValue());
  }
  addListener(callback: (region: Region) => void): string {
    return this.latitude.addListener(() => callback(this.__getValue()));
  }
  removeListener(id: string): void {
    this.latitude.removeListener(id);
  }
  removeAllListeners(): void {
    for (const key of REGION_KEYS) this[key].removeAllListeners();
  }
  spring(config: Partial<Region> & Record<string, unknown>) {
    return this.drive(config, LegacyAnimated.spring as never);
  }
  timing(config: Partial<Region> & Record<string, unknown>) {
    return this.drive(config, LegacyAnimated.timing as never);
  }
  __getValue(): Region {
    return {
      latitude: this.latitude.__getValue(),
      longitude: this.longitude.__getValue(),
      latitudeDelta: this.latitudeDelta.__getValue(),
      longitudeDelta: this.longitudeDelta.__getValue(),
    };
  }
  private drive(
    config: Partial<Region> & Record<string, unknown>,
    make: (value: unknown, config: object) => ReturnType<typeof LegacyAnimated.timing>,
  ) {
    const { latitude, longitude, latitudeDelta, longitudeDelta, ...options } = config;
    const targets = { latitude, longitude, latitudeDelta, longitudeDelta };
    return LegacyAnimated.parallel(
      REGION_KEYS.filter((key) => targets[key] !== undefined).map((key) =>
        make(this[key], { ...options, toValue: targets[key] }),
      ),
    );
  }
}
export default MapView;
