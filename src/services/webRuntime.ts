import { degraded, warnOnce } from "../host/degrade";
import { encodeUtf8 } from "./utf8";
import { multipartBody, PortableFormData } from "./formData";
import { RokuHostError } from "../scene/sceneGraph.types";

export class PortableDOMException extends Error {
  constructor(message = "", name = "Error") {
    super(message);
    this.name = name;
  }
}

export function abortReason(signal: { readonly reason?: unknown } | null | undefined): unknown {
  const reason = signal?.reason;
  return reason === undefined
    ? new PortableDOMException("The operation was aborted", "AbortError")
    : reason;
}

type AbortListener = EventListenerOrEventListenerObject;
type AbortRegistration = { once: boolean; release?: () => void };
function reportAbortListenerFailure(): void {
  warnOnce(
    "abort-listener",
    "RNR_ABORT_LISTENER",
    "An abort listener failed; remaining listeners still receive the cancellation.",
  );
}
function deliverAbortListener(work: () => unknown): void {
  try {
    const result = work();
    if (typeof (result as PromiseLike<unknown> | null | undefined)?.then === "function")
      void Promise.resolve(result).catch(reportAbortListenerFailure);
  } catch {
    reportAbortListenerFailure();
  }
}
export class PortableAbortSignal {
  aborted = false;
  reason: unknown;
  onabort: ((event: Event) => void) | null = null;
  private readonly listeners = new Map<AbortListener, AbortRegistration>();
  addEventListener(
    type: string,
    listener: AbortListener | null,
    options?: boolean | AddEventListenerOptions,
  ) {
    if (type !== "abort" || !listener || this.aborted || this.listeners.has(listener)) return;
    const configuration = typeof options === "object" ? options : undefined;
    const owner = configuration?.signal;
    if (owner?.aborted || Object.is(owner, this)) return;
    const registration: AbortRegistration = { once: configuration?.once === true };
    this.listeners.set(listener, registration);
    if (!owner) return;
    const retire = () => {
      if (this.listeners.get(listener) === registration) this.removeAbortListener(listener);
    };
    registration.release = () => owner.removeEventListener("abort", retire);
    try {
      owner.addEventListener("abort", retire, { once: true });
    } catch (error) {
      retire();
      throw error;
    }
    if (owner.aborted) retire();
  }
  removeEventListener(type: string, listener: AbortListener | null) {
    if (type === "abort" && listener) this.removeAbortListener(listener);
  }
  private removeAbortListener(listener: AbortListener) {
    const registration = this.listeners.get(listener);
    this.listeners.delete(listener);
    if (registration?.release) deliverAbortListener(registration.release);
  }
  throwIfAborted() {
    if (this.aborted) throw this.reason;
  }
  abort(reason: unknown = new PortableDOMException("The operation was aborted", "AbortError")) {
    if (this.aborted) return;
    this.aborted = true;
    this.reason = reason;
    const event = {
      type: "abort",
      target: this,
      currentTarget: this,
    } as unknown as Event;
    deliverAbortListener(() => this.onabort?.(event));
    for (const [listener, registration] of [...this.listeners]) {
      if (this.listeners.get(listener) !== registration) continue;
      if (registration.once) this.removeAbortListener(listener);
      deliverAbortListener(() =>
        typeof listener === "function"
          ? listener.call(this as unknown as EventTarget, event)
          : listener.handleEvent(event),
      );
    }
    for (const listener of this.listeners.keys()) this.removeAbortListener(listener);
  }
  static abort(reason?: unknown) {
    const signal = new PortableAbortSignal();
    signal.abort(reason);
    return signal;
  }
  static timeout(duration: number) {
    const milliseconds = typeof duration === "number" ? Math.trunc(duration) : NaN;
    if (!Number.isSafeInteger(milliseconds) || milliseconds < 0)
      throw new RangeError("Abort timeout must be within the nonnegative safe integer range");
    const signal = new PortableAbortSignal();
    const clock = globalThis.performance;
    const now = typeof clock?.now === "function" ? clock.now.bind(clock) : Date.now;
    const sampleClock = (): number | undefined => {
      try {
        const value = now();
        if (Number.isFinite(value)) return value;
      } catch {
        // The timer can still deliver the deadline using its scheduled intervals.
      }
      warnOnce(
        "abort-timeout-clock",
        "RNR_ABORT_TIMEOUT_CLOCK",
        "Roku could not read the timeout clock. The abort deadline uses its scheduled intervals.",
      );
    };
    let started = sampleClock();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const schedule = (remaining: number) => {
      const delay = Math.min(remaining, 2_147_483_647);
      try {
        timer = setTimeout(() => {
          if (signal.aborted) return;
          timer = undefined;
          // A suspended JS turn can resume after more than one chunk elapsed.
          let left = remaining - delay;
          if (left > 0 && started !== undefined) {
            const measured = sampleClock();
            if (measured === undefined) started = undefined;
            else left = Math.min(left, milliseconds - Math.max(0, measured - started));
          }
          if (left > 0) schedule(Math.ceil(left));
          else signal.abort(new PortableDOMException("The operation timed out", "TimeoutError"));
        }, delay);
        if (timer != null) {
          // A deadline alone should not keep a Node host test alive.
          (timer as unknown as { unref?: () => void }).unref?.();
          return;
        }
      } catch {
        // Retire the signal if the host refuses the initial deadline or a later chunk.
      }
      warnOnce(
        "abort-timeout-scheduler",
        "RNR_ABORT_TIMEOUT",
        "Roku could not schedule the abort deadline. The operation is cancelled.",
      );
      signal.abort(
        new PortableDOMException("The abort deadline could not be scheduled", "AbortError"),
      );
    };
    signal.addEventListener("abort", () => (timer == null ? undefined : clearTimeout(timer)), {
      once: true,
    });
    schedule(milliseconds);
    return signal;
  }
}
export class PortableAbortController {
  readonly signal = new PortableAbortSignal();
  abort(reason?: unknown) {
    this.signal.abort(reason);
  }
}

type HeaderInput = HeadersInit | PortableHeaders;
export class PortableHeaders implements Iterable<[string, string]> {
  private readonly fields = new Map<string, string>();
  constructor(input?: HeaderInput) {
    if (!input) return;
    if (typeof (input as Iterable<unknown>)[Symbol.iterator] === "function") {
      for (const entry of input as Iterable<[string, string]>) {
        if (!Array.isArray(entry) || entry.length !== 2)
          throw new TypeError("Headers require name/value pairs");
        this.append(entry[0], entry[1]);
      }
    } else for (const [name, value] of Object.entries(input)) this.append(name, value);
  }
  private name(value: string) {
    const name = String(value).toLowerCase();
    if (!/^[!#$%&'*+.^_`|~0-9a-z-]+$/.test(name)) throw new TypeError("Invalid header name");
    return name;
  }
  private value(value: string) {
    const text = String(value).replace(/^[\t ]+|[\t ]+$/g, "");
    if (/[\0\r\n]/.test(text)) throw new TypeError("Invalid header value");
    return text;
  }
  append(name: string, value: string) {
    const key = this.name(name),
      text = this.value(value);
    this.fields.set(key, this.fields.has(key) ? `${this.fields.get(key)}, ${text}` : text);
  }
  set(name: string, value: string) {
    this.fields.set(this.name(name), this.value(value));
  }
  delete(name: string) {
    this.fields.delete(this.name(name));
  }
  get(name: string) {
    return this.fields.get(this.name(name)) ?? null;
  }
  has(name: string) {
    return this.fields.has(this.name(name));
  }
  *entries(): IterableIterator<[string, string]> {
    yield* [...this.fields].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  }
  *keys() {
    for (const [key] of this.entries()) yield key;
  }
  *values() {
    for (const [, value] of this.entries()) yield value;
  }
  [Symbol.iterator]() {
    return this.entries();
  }
  forEach(
    callback: (value: string, key: string, headers: PortableHeaders) => void,
    thisArg?: unknown,
  ) {
    for (const [key, value] of this.entries()) callback.call(thisArg, value, key, this);
  }
  getSetCookie(): string[] {
    return [];
  } // Native API requests use explicit credentials, never a browser cookie jar.
}

interface ResponseDetails {
  readonly url: string;
  readonly redirected: boolean;
}

export class PortableResponse {
  readonly status: number;
  readonly statusText: string;
  readonly headers: PortableHeaders;
  readonly ok: boolean;
  readonly type = "default";
  readonly body = null;
  bodyUsed = false;
  private readonly data: string;
  constructor(
    body: string | null = null,
    init: ResponseInit = {},
    private readonly details?: ResponseDetails,
  ) {
    this.status = init.status ?? 200;
    if (!Number.isInteger(this.status) || this.status < 200 || this.status > 599)
      throw new RangeError("Invalid response status");
    if ([204, 205, 304].includes(this.status) && body !== null)
      throw new TypeError("This response status cannot have a body");
    this.data = body ?? "";
    this.statusText = init.statusText ?? "";
    this.headers = new PortableHeaders(init.headers);
    this.ok = this.status >= 200 && this.status < 300;
  }
  get redirected(): boolean {
    return this.details?.redirected ?? false;
  }
  get url(): string {
    return this.details?.url ?? "";
  }
  async text(): Promise<string> {
    if (this.bodyUsed) throw new TypeError("Response body was already consumed");
    this.bodyUsed = true;
    return this.data;
  }
  async json(): Promise<unknown> {
    return JSON.parse(await this.text());
  }
  async arrayBuffer(): Promise<ArrayBuffer> {
    return encodeUtf8(await this.text()).buffer as ArrayBuffer;
  }
  clone(): PortableResponse {
    if (this.bodyUsed) throw new TypeError("Response body was already consumed");
    return new PortableResponse(
      this.data || null,
      {
        status: this.status,
        statusText: this.statusText,
        headers: Object.fromEntries(this.headers),
      },
      this.details,
    );
  }
  static json(value: unknown, init: ResponseInit = {}) {
    const headers = new PortableHeaders(init.headers);
    if (!headers.has("content-type")) headers.set("content-type", "application/json");
    return new PortableResponse(JSON.stringify(value), {
      ...init,
      headers: headers as unknown as Headers,
    });
  }
}

function encodeSearchBody(body: RequestInit["body"], headers: PortableHeaders) {
  if (body instanceof PortableFormData) {
    const form = multipartBody(body, headers.get("content-type"));
    if (!headers.has("content-type")) headers.set("content-type", form.contentType);
    return form.body;
  }
  if (typeof URLSearchParams !== "function" || !(body instanceof URLSearchParams)) return body;
  if (!headers.has("content-type"))
    headers.set("content-type", "application/x-www-form-urlencoded;charset=UTF-8");
  return body.toString();
}

// Keep an absent body distinct from an explicitly empty text body without
// exposing a string as the public Request.body stream.
const requestBody = Symbol("requestBody");
export class PortableRequest {
  readonly url: string;
  readonly method: string;
  readonly headers: PortableHeaders;
  readonly signal: AbortSignal;
  readonly credentials: RequestCredentials;
  readonly redirect: RequestRedirect;
  bodyUsed = false;
  readonly [requestBody]?: string;
  constructor(input: string | URL | PortableRequest, init: RequestInit = {}) {
    const previous = input instanceof PortableRequest ? input : undefined;
    this.url = new URL(previous?.url ?? String(input)).href;
    this.method = String(init.method ?? previous?.method ?? "GET").toUpperCase();
    this.headers = new PortableHeaders(init.headers ?? previous?.headers);
    this.credentials = init.credentials ?? previous?.credentials ?? "same-origin";
    this.redirect = init.redirect ?? previous?.redirect ?? "follow";
    if (
      !["omit", "same-origin", "include"].includes(this.credentials) ||
      !["follow", "error", "manual"].includes(this.redirect)
    )
      throw new TypeError("Unsupported Request credential or redirect policy");
    const signal = init.signal === undefined ? previous?.signal : init.signal;
    this.signal = signal ?? (new PortableAbortController().signal as unknown as AbortSignal);
    if (init.body == null && previous?.bodyUsed)
      throw new TypeError("Request body was already consumed");
    const body = encodeSearchBody(init.body ?? previous?.[requestBody], this.headers);
    if (body == null) return;
    if (typeof body !== "string")
      throw new RokuHostError("C22_FETCH_BODY", "Request admits text bodies only");
    if (["GET", "HEAD"].includes(this.method))
      throw new TypeError("GET and HEAD requests cannot have a body");
    this[requestBody] = body;
    // The new request takes the body over, as in a browser. Sending both would
    // dispatch it twice; clone() makes an independent copy.
    if (init.body == null && previous) previous.bodyUsed = true;
  }
  async text() {
    if (this.bodyUsed) throw new TypeError("Request body was already consumed");
    if (this[requestBody] === undefined) return "";
    this.bodyUsed = true;
    return this[requestBody];
  }
  async json() {
    return JSON.parse(await this.text());
  }
  clone() {
    if (this.bodyUsed) throw new TypeError("Request body was already consumed");
    const copy = new PortableRequest(this);
    this.bodyUsed = false;
    return copy;
  }
}

export interface WebRequest {
  readonly url: string;
  readonly method: string;
  readonly headers: Readonly<Record<string, string>>;
  readonly body?: string;
  readonly signal?: AbortSignal;
  readonly redirect?: WebRedirectMode;
}
export interface WebResponse {
  readonly status: number;
  readonly headers: Readonly<Record<string, string>>;
  readonly body: string;
  /** Final response URL, when observed by the transport. */
  readonly url?: string;
  readonly redirected?: boolean;
}
export type WebRedirectMode = "follow" | "error";
export type WebTransport = ((request: WebRequest) => Promise<WebResponse>) & {
  /** Omission preserves the legacy follow-only contract. Each advertised mode
   * must be enforced before a redirect hop, not inferred from a final response. */
  readonly redirectModes?: readonly WebRedirectMode[];
};

/** The SDK fetch takes a native Request, not the browser's second init argument. */
export function createPortableFetch(transport: WebTransport) {
  const modes = [...(transport.redirectModes ?? ["follow"])];
  if (modes.some((mode) => mode !== "follow" && mode !== "error"))
    throw new TypeError("Unsupported transport redirect capability");
  return async (input: RequestInfo | URL, init: RequestInit = {}): Promise<Response> => {
    const request = typeof input === "object" && "url" in input ? (input as Request) : undefined;
    const url = new URL(request?.url ?? String(input));
    if (!["http:", "https:"].includes(url.protocol))
      throw new TypeError("Fetch requires an HTTP URL");
    if (url.username || url.password) throw new TypeError("Fetch URLs cannot contain credentials");
    url.hash = "";
    const signal = init.signal === undefined ? request?.signal : init.signal;
    if (signal?.aborted) throw abortReason(signal);
    if ((init.credentials ?? request?.credentials) === "include")
      degraded(
        "C22_FETCH_COOKIES",
        'Native requests have no browser cookie jar; credentials: "include" sends and stores no cookies. Send an Authorization header instead.',
      );
    const redirect = init.redirect ?? request?.redirect ?? "follow";
    if (!["follow", "error", "manual"].includes(redirect))
      throw new TypeError("Invalid redirect policy");
    if (!modes.includes(redirect as WebRedirectMode))
      throw new RokuHostError(
        "C22_FETCH_REDIRECT",
        "This transport cannot enforce the requested redirect policy",
      );
    const method = String(init.method ?? request?.method ?? "GET").toUpperCase();
    if (!["GET", "HEAD", "POST", "PUT", "PATCH", "DELETE"].includes(method))
      throw new TypeError("Unsupported request method");
    const headers = new PortableHeaders(init.headers ?? request?.headers);
    let rejectCancellation!: (reason: unknown) => void;
    const cancelled = new Promise<never>((_, reject) => {
      rejectCancellation = reject;
    });
    // A body reader or transport can synchronously abort and throw before its race attaches.
    void cancelled.catch(() => {});
    const cancel = () => rejectCancellation(abortReason(signal));
    const wait = <Value>(pending: Promise<Value>) => Promise.race([pending, cancelled]);
    try {
      signal?.addEventListener("abort", cancel, { once: true });
      if (signal?.aborted) throw abortReason(signal);
      let body = init.body;
      if (
        body == null &&
        request &&
        !["GET", "HEAD"].includes(request.method) &&
        (request instanceof PortableRequest ? request[requestBody] != null : request.body !== null)
      ) {
        if (["GET", "HEAD"].includes(method))
          throw new TypeError("GET and HEAD requests cannot have a body");
        // Sending a portable request consumes its body. A caller that needs
        // another copy can clone it before dispatch, including for FormData.
        const source = request instanceof PortableRequest ? request : request.clone();
        body = await wait(source.text());
      }
      body = encodeSearchBody(body, headers);
      if (body != null && typeof body !== "string")
        throw new RokuHostError(
          "C22_FETCH_BODY",
          "This native transport admits text request bodies only",
        );
      if (["GET", "HEAD"].includes(method) && body != null)
        throw new TypeError("GET and HEAD requests cannot have a body");
      // Do not issue the native request if the body completed during cancellation.
      if (signal?.aborted) throw abortReason(signal);
      const result = await wait(
        transport({
          url: url.href,
          method,
          redirect: redirect as WebRedirectMode,
          headers: Object.fromEntries(headers),
          ...(body == null ? {} : { body }),
          ...(signal ? { signal } : {}),
        }),
      );
      if (signal?.aborted) throw abortReason(signal);
      if (
        redirect === "error" &&
        (result.redirected === true ||
          [301, 302, 303, 307, 308].includes(result.status) ||
          (result.url && result.url !== url.href))
      )
        throw new TypeError("A redirect is not allowed for this request");
      const response = new PortableResponse(
        [204, 205, 304].includes(result.status) ? null : result.body,
        { status: result.status, headers: result.headers },
        {
          url: result.url || url.href,
          redirected: result.redirected ?? Boolean(result.url && result.url !== url.href),
        },
      );
      return response as unknown as Response;
    } finally {
      signal?.removeEventListener("abort", cancel);
    }
  };
}
