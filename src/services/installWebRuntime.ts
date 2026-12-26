import { PortableTextDecoder } from "./textDecoder";
import { PortableFormData } from "./formData";
import { URL, URLSearchParams } from "./vendor/portableURL.mjs";
import { portableStructuredClone } from "./structuredClone";
import { installLanguageRuntime } from "./languageRuntime";
import { UnavailableWebSocket } from "./unavailableWebSocket";
import { PortableTextEncoder } from "./utf8";
import {
  PortableAbortController,
  PortableAbortSignal,
  PortableDOMException,
  PortableHeaders,
  PortableRequest,
  PortableResponse,
  createPortableFetch,
  type WebTransport,
} from "./webRuntime";
import { createPortableIntl, needsPortableIntl } from "./portableIntl";
export { createPortableFetch } from "./webRuntime";
export type { WebTransport, WebRequest, WebResponse, WebRedirectMode } from "./webRuntime";

interface GlobalLease {
  readonly value: unknown;
}
const owners = new WeakMap<
  object,
  Map<
    string,
    {
      previous?: PropertyDescriptor;
      leases: GlobalLease[];
    }
  >
>();

// Releases that a host refused in part. The caller may have no way to repeat
// one: a failed installation throws, and a closed root releases only once.
const unfinished = new WeakMap<object, Set<() => void>>();

/** Try the refused releases again. One that is refused again stays for later. */
function finishReleases(target: object, reported?: () => void) {
  const waiting = unfinished.get(target);
  if (!waiting) return;
  for (const release of [...waiting]) {
    if (release === reported) continue;
    try {
      release();
    } catch {
      /* The first failure was already reported. */
    }
  }
}

/** A classic-script channel's top-level `var` or function (the Roku build emits one;
 * see build/scriptScope.mjs) is a non-configurable, writable global, such as the Roku
 * SDK's own `Request`. Replace and restore such a value by assignment. */
function setGlobal(target: Record<string, unknown>, key: string, descriptor: PropertyDescriptor) {
  const current = Object.getOwnPropertyDescriptor(target, key);
  if (current && !current.configurable && current.writable && "value" in descriptor)
    target[key] = descriptor.value;
  else Object.defineProperty(target, key, descriptor);
}

function webGlobals(
  target: Record<string, unknown>,
  transport?: WebTransport,
  timeZone?: string | null,
) {
  const values: Record<string, unknown> = {
    URL,
    URLSearchParams,
    FormData: PortableFormData,
    Headers: PortableHeaders,
    Request: PortableRequest,
    Response: PortableResponse,
    DOMException: PortableDOMException,
    AbortController: PortableAbortController,
    AbortSignal: PortableAbortSignal,
  };
  const leasedNavigator = owners.get(target)?.get("navigator")?.leases.at(-1)?.value;
  // A host getter may initialize native services or throw. Leave it untouched,
  // including when it replaces a navigator installed by an earlier root.
  const navigator = Object.getOwnPropertyDescriptor(target, "navigator");
  if (
    !("navigator" in target) ||
    (navigator &&
      "value" in navigator &&
      navigator.value === undefined &&
      (navigator.writable || navigator.configurable))
  )
    values.navigator = { product: "ReactNative" };
  else if (leasedNavigator !== undefined && navigator?.value === leasedNavigator)
    values.navigator = leasedNavigator;
  const currentIntl = target.Intl;
  const leasedIntl = owners.get(target)?.get("Intl")?.leases.at(-1)?.value;
  if (leasedIntl !== undefined && currentIntl === leasedIntl) values.Intl = currentIntl;
  else if (needsPortableIntl(currentIntl))
    values.Intl = createPortableIntl(
      timeZone,
      currentIntl == null ? undefined : Object(currentIntl),
    );
  if (
    typeof target.structuredClone !== "function" ||
    target.structuredClone === portableStructuredClone
  )
    values.structuredClone = portableStructuredClone;
  if (typeof target.TextDecoder !== "function" || target.TextDecoder === PortableTextDecoder)
    values.TextDecoder = PortableTextDecoder;
  if (transport) values.fetch = createPortableFetch(transport);
  if (typeof target.TextEncoder !== "function" || target.TextEncoder === PortableTextEncoder)
    values.TextEncoder = PortableTextEncoder;
  if (typeof target.WebSocket !== "function" || target.WebSocket === UnavailableWebSocket)
    values.WebSocket = UnavailableWebSocket;
  return values;
}

/** Install before the product graph is initialized. Returning a lease also
 * lets host qualification restore its original globals without leaking state. */
export function installWebRuntime(
  transport?: WebTransport,
  target: Record<string, unknown> = globalThis as unknown as Record<string, unknown>,
  timeZone?: string | null,
): () => void {
  finishReleases(target);
  const releaseLanguage = installLanguageRuntime();
  let entries = owners.get(target);
  if (!entries) owners.set(target, (entries = new Map()));
  const releases = new Set<() => void>([releaseLanguage]);
  const attempt = () => {
    const failures: unknown[] = [];
    for (const work of [...releases]) {
      try {
        work();
        releases.delete(work);
      } catch (error) {
        failures.push(error);
      }
    }
    if (!entries.size && owners.get(target) === entries) owners.delete(target);
    let waiting = unfinished.get(target);
    if (releases.size) {
      if (!waiting) unfinished.set(target, (waiting = new Set()));
      waiting.add(attempt);
    } else if (waiting?.delete(attempt) && !waiting.size) unfinished.delete(target);
    if (failures.length) throw failures[0];
  };
  const release = () => {
    if (!releases.size) return;
    try {
      attempt();
    } finally {
      // This release may have put back a value that an earlier one left behind.
      finishReleases(target, attempt);
    }
  };
  try {
    // Reading host globals or validating transport capabilities can fail
    // before the first web global is written. The language lease is live.
    const values = webGlobals(target, transport, timeZone);
    for (const [key, value] of Object.entries(values)) {
      const entry = entries.get(key) ?? {
        previous: Object.getOwnPropertyDescriptor(target, key),
        leases: [],
      };
      const lease = { value };
      setGlobal(target, key, { value, writable: true, configurable: true });
      entries.set(key, entry);
      entry.leases.push(lease);
      releases.add(() => {
        const index = entry.leases.indexOf(lease);
        if (index < 0) return;
        if (
          index === entry.leases.length - 1 &&
          Object.getOwnPropertyDescriptor(target, key)?.value === value
        ) {
          const previous = entry.leases[index - 1];
          if (previous)
            setGlobal(target, key, {
              value: previous.value,
              writable: true,
              configurable: true,
            });
          else if (entry.previous) setGlobal(target, key, entry.previous);
          else if (!Reflect.deleteProperty(target, key))
            throw new TypeError(`Cannot release web global ${key}`);
        }
        entry.leases.splice(index, 1);
        if (!entry.leases.length) entries.delete(key);
      });
    }
  } catch (error) {
    try {
      release();
    } catch {
      /* Preserve the installation error. */
    }
    throw error;
  }
  return release;
}
