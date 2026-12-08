import { useSyncExternalStore } from "react";
import { nativeLinkingSystem, subscribeNativeSystem } from "../react-native/environment";
import { degraded } from "../host/degrade";
import { RokuHostError } from "../scene/sceneGraph.types";
import expoConstants from "./expoConstants";

export const getInitialURL = async (): Promise<string | null> =>
  nativeLinkingSystem()?.getSnapshot().initialURL ?? null;
export const getLinkingURL = (): string | null =>
  nativeLinkingSystem()?.getSnapshot().linkingURL ?? null;
export const clearInitialURL = (): void => nativeLinkingSystem()?.publish({ linkingURL: null });
const subscribe = (changed: () => void) =>
  subscribeNativeSystem((event) => {
    if (event.type === "url") changed();
  });
export const useLinkingURL = (): string | null => useSyncExternalStore(subscribe, getLinkingURL);
export const useURL = useLinkingURL;
export const canOpenURL = async (): Promise<boolean> => false;
export async function openURL(): Promise<never> {
  throw new RokuHostError(
    "C09_EXTERNAL_URL",
    "The Roku launcher has no external URL capability installed",
  );
}

export interface ParsedURL {
  scheme: string | null;
  hostname: string | null;
  path: string | null;
  queryParams: Record<string, string | undefined> | null;
}
export interface CreateURLOptions {
  scheme?: string;
  queryParams?: Record<string, string | number | boolean | undefined | null>;
  isTripleSlashed?: boolean;
}
export type URLListener = (event: { url: string }) => void;
export interface EmitterSubscription {
  remove(): void;
}
export interface SendIntentExtras {
  key: string;
  value: string | number | boolean;
}
export type SchemeOptions = { scheme?: string | string[] };

/** The schemes the app config declares (`expo.scheme`); a Roku channel has no URL scheme of its own. */
export function collectManifestSchemes(): string[] {
  const scheme = (expoConstants.expoConfig as { scheme?: string | string[] }).scheme;
  return scheme === undefined ? [] : Array.isArray(scheme) ? scheme : [scheme];
}
export const hasConstantsManifest = (): boolean => true;
export const hasCustomScheme = (): boolean => collectManifestSchemes().length > 0;

/** The scheme Expo would use: the option, the app config's first scheme, then `exp`, which Expo Go uses. */
export function resolveScheme(options: SchemeOptions = {}): string {
  const given = Array.isArray(options.scheme) ? options.scheme[0] : options.scheme;
  const scheme = given ?? collectManifestSchemes()[0];
  if (scheme) return scheme.replace(/:\/\/.*$/, "");
  degraded(
    "C09_EXTERNAL_URL",
    "No URL scheme is configured (expo.scheme) and a Roku channel has no scheme of its own; createURL uses exp, as Expo Go does.",
    "linking-scheme",
  );
  return "exp";
}

/** Build a link using the app's scheme and Expo's path and query conventions. */
export function createURL(
  path?: string,
  { scheme, queryParams = {}, isTripleSlashed = false }: CreateURLOptions = {},
): string {
  const resolved = resolveScheme({ scheme });
  let pathPart = path ?? "";
  if (pathPart && isTripleSlashed && !pathPart.startsWith("/")) pathPart = `/${pathPart}`;
  const query = new URLSearchParams(
    Object.fromEntries(
      Object.entries(queryParams)
        .filter(([, value]) => value != null)
        .map(([key, value]) => [key, String(value)]),
    ),
  ).toString();
  // Two slashes after the scheme, and a leading slash on the path when it has three.
  return encodeURI(`${resolved}://${pathPart}`) + (query ? `?${query}` : "");
}

function validateURL(url: unknown): asserts url is string {
  if (typeof url !== "string") throw new Error(`Invalid URL: should be a string. Was: ${url}`);
  if (!url) throw new Error("Invalid URL: cannot be empty");
}

/** Pull the scheme, host, path and query out of a URL, as Expo does. */
export function parse(url: string): ParsedURL {
  validateURL(url);
  const queryParams: Record<string, string> = {};
  let path: string | null = null;
  let hostname: string | null = null;
  let scheme: string | null = null;
  try {
    const parsed = new URL(url);
    parsed.searchParams.forEach((value, key) => {
      queryParams[key] = value;
    });
    path = parsed.pathname || null;
    hostname = parsed.hostname || null;
    scheme = parsed.protocol || null;
  } catch {
    path = url;
  }
  if (scheme) scheme = scheme.slice(0, -1);
  if (path) {
    path = path.replace(/^\//, "");
    if (path.includes("+")) path = path.slice(path.indexOf("+") + 1);
  }
  return { hostname, path, queryParams, scheme };
}

/** Return the link unchanged outside Expo Go. */
export const unwrapDevLaunchURL = (url: string): string => url;

export async function parseInitialURLAsync(): Promise<ParsedURL> {
  const url = await getInitialURL();
  return url ? parse(url) : { scheme: null, hostname: null, path: null, queryParams: null };
}

export function addEventListener(type: "url", handler: URLListener): EmitterSubscription {
  const remove = subscribeNativeSystem((event) => {
    if (event.type === type && typeof event.value === "string") handler({ url: event.value });
  });
  return { remove };
}

export async function openSettings(): Promise<void> {
  degraded(
    "C09_EXTERNAL_URL",
    "Roku apps cannot open the system settings from a channel; openSettings opens nothing.",
    "linking-settings",
  );
}

/** Expo rejects `sendIntent` off Android; there is no intent to send on a Roku. */
export async function sendIntent(action: string, extras?: SendIntentExtras[]): Promise<never> {
  void action;
  void extras;
  throw new RokuHostError("C09_EXTERNAL_URL", "Linking.sendIntent exists only on Android");
}
