import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { warnOnce } from "../host/degrade";
import { nativeNetworkFacts, subscribeNativeSystem } from "../react-native/environment";
import type { NetworkFacts } from "../react-native/NativeSystemState";

/**
 * `@react-native-community/netinfo` on Roku. The device reports whether it has
 * a network link, whether that link is Wi-Fi or Ethernet, and Roku's own
 * internet check; this adapter turns those into NetInfo states. Addresses,
 * network names and signal strength are not reported (they are `null`).
 */

export const NetInfoStateType = Object.freeze({
  unknown: "unknown",
  none: "none",
  cellular: "cellular",
  wifi: "wifi",
  bluetooth: "bluetooth",
  ethernet: "ethernet",
  wimax: "wimax",
  vpn: "vpn",
  other: "other",
} as const);
export type NetInfoStateType = (typeof NetInfoStateType)[keyof typeof NetInfoStateType];
export const NetInfoCellularGeneration = Object.freeze({
  "2g": "2g",
  "3g": "3g",
  "4g": "4g",
  "5g": "5g",
} as const);

export interface NetInfoWifiDetails {
  readonly ssid: null;
  readonly bssid: null;
  readonly strength: null;
  readonly ipAddress: null;
  readonly subnet: null;
  readonly frequency: null;
  readonly linkSpeed: null;
  readonly rxLinkSpeed: null;
  readonly txLinkSpeed: null;
  readonly isConnectionExpensive: false;
}
export interface NetInfoEthernetDetails {
  readonly ipAddress: null;
  readonly subnet: null;
  readonly isConnectionExpensive: false;
}
export interface NetInfoState {
  readonly type: NetInfoStateType;
  /** `null` until the device has reported its network. */
  readonly isConnected: boolean | null;
  /** Roku's own internet check; `null` when it has not reported one. */
  readonly isInternetReachable: boolean | null;
  readonly isWifiEnabled?: boolean;
  readonly details:
    NetInfoWifiDetails | NetInfoEthernetDetails | { readonly isConnectionExpensive: false } | null;
}
export type NetInfoChangeHandler = (state: NetInfoState) => void;
export type NetInfoSubscription = () => void;
/** Accepted for source compatibility. Roku checks reachability itself, so the URL settings are not used. */
export interface NetInfoConfiguration {
  readonly reachabilityUrl?: string;
  readonly reachabilityTest?: (response: Response) => Promise<boolean>;
  readonly reachabilityLongTimeout?: number;
  readonly reachabilityShortTimeout?: number;
  readonly reachabilityRequestTimeout?: number;
  readonly reachabilityShouldRun?: () => boolean;
  readonly shouldFetchWiFiSSID?: boolean;
  readonly useNativeReachability?: boolean;
}

const unknown: NetInfoState = Object.freeze({
  type: "unknown",
  isConnected: null,
  isInternetReachable: null,
  details: null,
});
const wifiDetails: NetInfoWifiDetails = Object.freeze({
  ssid: null,
  bssid: null,
  strength: null,
  ipAddress: null,
  subnet: null,
  frequency: null,
  linkSpeed: null,
  rxLinkSpeed: null,
  txLinkSpeed: null,
  isConnectionExpensive: false,
});
const ethernetDetails: NetInfoEthernetDetails = Object.freeze({
  ipAddress: null,
  subnet: null,
  isConnectionExpensive: false,
});

let cachedFacts: string | undefined,
  cachedState: NetInfoState = unknown;
/** The NetInfo state for the device's facts; the same object while they do not change. */
function netInfoState(facts: NetworkFacts | undefined): NetInfoState {
  if (!facts || typeof facts.connected !== "boolean") return unknown;
  const key = JSON.stringify(facts);
  if (key === cachedFacts) return cachedState;
  const connected = facts.connected;
  const type: NetInfoStateType = !connected
    ? "none"
    : facts.connectionType === "WiFiConnection"
      ? "wifi"
      : facts.connectionType === "WiredConnection"
        ? "ethernet"
        : "other";
  cachedFacts = key;
  cachedState = Object.freeze({
    type,
    isConnected: connected,
    isInternetReachable: !connected
      ? false
      : typeof facts.internet === "boolean"
        ? facts.internet
        : null,
    ...(type === "wifi" ? { isWifiEnabled: true } : {}),
    details:
      type === "wifi"
        ? wifiDetails
        : type === "ethernet"
          ? ethernetDetails
          : type === "other"
            ? Object.freeze({ isConnectionExpensive: false as const })
            : null,
  });
  return cachedState;
}

const current = () => netInfoState(nativeNetworkFacts());
const subscribe = (listener: () => void) =>
  subscribeNativeSystem((event) => {
    if (event.type === "network") listener();
  });

/**
 * How long `fetch` waits for the device's first network report. The device
 * reports just after startup; an app that calls `fetch` while it mounts gets
 * the real state, as on Android and iOS, not a placeholder.
 */
const firstReportTimeout = 5000;
let waiting: Promise<NetInfoState> | undefined;
/** The state once the device has reported it, or `unknown` after `firstReportTimeout`. */
function known(): Promise<NetInfoState> {
  const state = current();
  if (state !== unknown) return Promise.resolve(state);
  if (waiting) return waiting;
  let finish = () => {};
  let timer: ReturnType<typeof setTimeout>;
  try {
    timer = setTimeout(() => finish(), firstReportTimeout);
  } catch {
    warnOnce(
      "netinfo-first-report-timer",
      "C21_NETWORK",
      "NetInfo could not start its first-report timer. It uses the current state until a new report arrives.",
    );
    return Promise.resolve(state);
  }
  return (waiting = new Promise<NetInfoState>((resolve) => {
    const release = subscribe(() => {
      if (current() !== unknown) finish();
    });
    finish = () => {
      finish = () => {};
      release();
      waiting = undefined;
      try {
        clearTimeout(timer);
      } catch {
        warnOnce(
          "netinfo-first-report-clear",
          "C21_NETWORK",
          "NetInfo could not cancel its first-report timer. It keeps the received network state.",
        );
      }
      resolve(current());
    };
  }));
}

function warnIgnoredConfiguration(configuration?: NetInfoConfiguration): void {
  if (
    configuration &&
    Object.entries(configuration).some(
      ([key, value]) => value !== undefined && (key !== "useNativeReachability" || value !== true),
    )
  )
    warnOnce(
      "netinfo-reachability-config",
      "C21_NETWORK",
      "Roku uses its device internet check for NetInfo. JavaScript reachability settings are unavailable.",
    );
}

/** Accepted; Roku's internet check replaces NetInfo's reachability requests. */
export function configure(configuration: NetInfoConfiguration): void {
  warnIgnoredConfiguration(configuration);
}

/**
 * The device's state. Before its first report this waits for it (at most
 * `firstReportTimeout`). `requestedInterface` is accepted and ignored.
 */
export function fetch(_requestedInterface?: string): Promise<NetInfoState> {
  return known();
}

/** Like `fetch`; the device pushes changes as they happen. */
export function refresh(): Promise<NetInfoState> {
  return known();
}

function reportListenerFailure() {
  warnOnce(
    "netinfo-listener",
    "C21_NETWORK",
    "A NetInfo listener failed. Network observations continue.",
  );
}

/**
 * Calls `listener` with the device's state once it is known (as `fetch`
 * resolves), then whenever it changes. Returns the unsubscribe function.
 */
export function addEventListener(listener: NetInfoChangeHandler): NetInfoSubscription {
  let active = true,
    started = false,
    last: NetInfoState | undefined;
  const deliver = () => {
    const state = current();
    if (!active || state === last) return;
    last = state;
    try {
      void Promise.resolve(listener(state)).catch(reportListenerFailure);
    } catch {
      reportListenerFailure();
    }
  };
  const release = subscribe(() => {
    if (started) deliver();
  });
  void known().then(() => {
    started = true;
    deliver();
  });
  return () => {
    active = false;
    release();
  };
}

export function useNetInfo(configuration?: NetInfoConfiguration): NetInfoState {
  warnIgnoredConfiguration(configuration);
  return useSyncExternalStore(subscribe, current, current);
}

export function useNetInfoInstance(
  isPaused = false,
  configuration?: NetInfoConfiguration,
): { netInfo: NetInfoState; refresh: () => void } {
  warnIgnoredConfiguration(configuration);
  const [netInfo, setNetInfo] = useState(current);
  const paused = useRef(isPaused);
  paused.current = isPaused;
  useEffect(() => {
    if (isPaused) return;
    setNetInfo(current());
    return subscribe(() => setNetInfo(current()));
  }, [isPaused]);
  const refreshState = useCallback(() => {
    if (!paused.current) setNetInfo(current());
  }, []);
  return { netInfo, refresh: refreshState };
}

const NetInfo = Object.freeze({
  configure,
  fetch,
  refresh,
  addEventListener,
  useNetInfo,
  useNetInfoInstance,
});
export default NetInfo;
