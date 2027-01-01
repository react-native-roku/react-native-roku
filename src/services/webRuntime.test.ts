import { describe, expect, it, vi } from "vitest";
import { developmentWarnings } from "../host/degrade.fixture";
import {
  createPortableFetch,
  PortableAbortController,
  PortableAbortSignal,
  PortableHeaders,
  PortableRequest,
  PortableResponse,
  type WebRequest,
} from "./webRuntime";
import { installWebRuntime } from "./installWebRuntime";
import * as language from "./languageRuntime";
import { PortableFormData } from "./formData";

const warnings = developmentWarnings();

describe("application web API compatibility", () => {
  it("releases the language runtime if inspecting a host global fails", () => {
    const release = vi.fn();
    const install = vi.spyOn(language, "installLanguageRuntime").mockReturnValueOnce(release);
    const target = {
      get Intl(): never {
        throw new Error("Intl unavailable");
      },
    };
    try {
      expect(() => installWebRuntime(undefined, target)).toThrow("Intl unavailable");
      expect(release).toHaveBeenCalledOnce();
      expect(Reflect.ownKeys(target)).toEqual(["Intl"]);
    } finally {
      install.mockRestore();
    }
  });

  it("leases FormData and navigator through overlapping installs and restores host globals", () => {
    const target: Record<string, unknown> = {};
    const first = installWebRuntime(undefined, target);
    const navigator = target.navigator;
    const second = installWebRuntime(undefined, target);
    try {
      first();
      expect(target.navigator).toBe(navigator);
      expect(navigator).toEqual({ product: "ReactNative" });
      expect(target.FormData).toBe(PortableFormData);
      for (const name of ["XMLHttpRequest", "Blob", "File", "FileReader"])
        expect(name in target).toBe(false);
    } finally {
      second();
      first();
    }
    expect("navigator" in target).toBe(false);
    expect("FormData" in target).toBe(false);
    const original = Object.freeze({ product: "host" });
    Object.defineProperty(target, "navigator", { value: original });
    class HostFormData {}
    target.FormData = HostFormData;
    const release = installWebRuntime(undefined, target);
    try {
      expect(target.navigator).toBe(original);
      expect(target.FormData).toBe(PortableFormData);
    } finally {
      release();
    }
    expect(target.navigator).toBe(original);
    expect(target.FormData).toBe(HostFormData);
  });

  it.each(["navigator", "FormData"])("retries a refused deletion of %s on release", (name) => {
    let blocked = true;
    const target = new Proxy<Record<string, unknown>>(
      {},
      {
        deleteProperty(object, key) {
          if (blocked && key === name) return false;
          return Reflect.deleteProperty(object, key);
        },
      },
    );
    const release = installWebRuntime(undefined, target);
    try {
      expect(release).toThrow("Cannot release web global " + name);
      expect(Reflect.ownKeys(target)).toEqual([name]);
      blocked = false;
      release();
      expect(Reflect.ownKeys(target)).toEqual([]);
      const successor = installWebRuntime(undefined, target);
      try {
        release();
        expect(Object.hasOwn(target, name)).toBe(true);
      } finally {
        successor();
      }
    } finally {
      blocked = false;
      release();
    }
  });

  it.each(["before", "after"])(
    "finishes a refused rollback when the host allows it %s the next install",
    (moment) => {
      const headers = { value: "host", writable: false, configurable: true, enumerable: false };
      const object: Record<string, unknown> = {};
      Object.defineProperty(object, "Headers", headers);
      let refuseHeaders = true;
      let refuseDelete = true;
      const target = new Proxy(object, {
        defineProperty(owner, key, descriptor) {
          if (key === "Headers" && refuseHeaders) {
            refuseHeaders = false;
            return false;
          }
          return Reflect.defineProperty(owner, key, descriptor);
        },
        deleteProperty(owner, key) {
          return key === "FormData" && refuseDelete ? false : Reflect.deleteProperty(owner, key);
        },
      });
      expect(() => installWebRuntime(undefined, target)).toThrow("Headers");
      expect(Reflect.ownKeys(object).sort()).toEqual(["FormData", "Headers"]);
      if (moment === "before") refuseDelete = false;
      const release = installWebRuntime(undefined, target);
      expect(object.FormData).toBe(PortableFormData);
      refuseDelete = false;
      release();
      expect(Reflect.ownKeys(object)).toEqual(["Headers"]);
      expect(Object.getOwnPropertyDescriptor(object, "Headers")).toEqual(headers);
    },
  );

  it("does not probe a host navigator getter or replace one between leases", () => {
    const get = vi.fn(() => {
      throw new Error("Native navigator is not ready");
    });
    const prototype = Object.defineProperty({}, "navigator", { get });
    const inherited = Object.create(prototype) as Record<string, unknown>;
    const release = installWebRuntime(undefined, inherited);
    try {
      expect(Object.hasOwn(inherited, "navigator")).toBe(false);
    } finally {
      release();
    }
    const target: Record<string, unknown> = {};
    const first = installWebRuntime(undefined, target);
    try {
      Object.defineProperty(target, "navigator", { get });
      const second = installWebRuntime(undefined, target);
      first();
      second();
    } finally {
      first();
    }
    expect(get).not.toHaveBeenCalled();
    expect(Object.getOwnPropertyDescriptor(target, "navigator")?.get).toBe(get);
  });

  it("restores an undefined navigator slot after overlapping roots close in reverse order", () => {
    const target: Record<string, unknown> = {};
    Object.defineProperty(target, "navigator", { value: undefined, writable: true });
    const previous = Object.getOwnPropertyDescriptor(target, "navigator");
    const first = installWebRuntime(undefined, target);
    try {
      const second = installWebRuntime(undefined, target);
      second();
      expect(target.navigator).toEqual({ product: "ReactNative" });
    } finally {
      first();
    }
    expect(Object.getOwnPropertyDescriptor(target, "navigator")).toEqual(previous);
  });

  it.each(["fetch", "Request"])("posts exact text multipart bytes through %s", async (via) => {
    const requests: WebRequest[] = [];
    const target: Record<string, unknown> = {};
    const release = installWebRuntime(async (request) => {
      requests.push(request);
      return { status: 200, headers: {}, body: "ok" };
    }, target);
    try {
      const fetch = target.fetch as typeof globalThis.fetch;
      const body = new (target.FormData as typeof FormData)();
      body.append("tag", "café");
      body.append("tag", "✓");
      const url = "https://fixture.invalid/form";
      const init = { method: "POST", body };
      if (via === "Request") {
        const request = new (target.Request as typeof Request)(url, init);
        body.append("late", "ignored");
        await fetch(request.clone());
        expect(await request.text()).toBe(requests[0].body);
      } else await fetch(url, init);
      expect(requests).toHaveLength(1);
      const type = requests[0].headers["content-type"];
      expect(type).toMatch(/^multipart\/form-data; boundary=[a-zA-Z0-9-]+$/);
      const boundary = type.split("boundary=")[1];
      expect(requests[0].body).toBe(
        `--${boundary}\r\nContent-Disposition: form-data; name="tag"\r\n\r\ncafé\r\n` +
          `--${boundary}\r\nContent-Disposition: form-data; name="tag"\r\n\r\n✓\r\n` +
          `--${boundary}--\r\n`,
      );
    } finally {
      release();
    }
  });

  it("consumes the submitted form request once and leaves its clone independent", async () => {
    const sent: WebRequest[] = [];
    const fetch = createPortableFetch(async (request) => {
      sent.push(request);
      return { status: 200, headers: {}, body: "" };
    });
    const form = new PortableFormData();
    form.append("tag", "first");
    const source = new PortableRequest("https://fixture.invalid/form", {
      method: "POST",
      body: form as unknown as FormData,
    });
    const copy = source.clone();
    const request = source as unknown as Request;
    await expect(fetch(request, { method: "GET" })).rejects.toThrow(TypeError);
    expect(source.bodyUsed).toBe(false);
    const first = fetch(request);
    expect(source.bodyUsed).toBe(true);
    expect(copy.bodyUsed).toBe(false);
    await expect(fetch(request)).rejects.toThrow("already consumed");
    await first;
    expect(() => source.clone()).toThrow("already consumed");
    expect(sent).toHaveLength(1);
    await fetch(copy as unknown as Request);
    expect(copy.bodyUsed).toBe(true);
    expect(sent[1].body).toBe(sent[0].body);
    expect(sent[1].headers).toEqual(sent[0].headers);
  });

  it("keeps the multipart bytes when forwarding a request with a null body option", async () => {
    const requests: WebRequest[] = [];
    const fetch = createPortableFetch(async (request) => {
      requests.push(request);
      return { status: 200, headers: {}, body: "" };
    });
    const form = new PortableFormData();
    form.append("tag", "original");
    const source = new PortableRequest("https://fixture.invalid/form", {
      method: "POST",
      body: form as unknown as FormData,
    });
    const data = await source.clone().text();
    const copy = new PortableRequest(source, { body: null });
    await fetch(copy as unknown as Request, { body: null });
    expect(requests[0].body).toBe(data);
    expect(data).toContain('name="tag"\r\n\r\noriginal');
    expect(requests[0].headers["content-type"]).toBe(source.headers.get("content-type"));
    expect(() => new PortableRequest(source)).toThrow("already consumed");
    await expect(fetch(source as unknown as Request, { body: null })).rejects.toThrow(
      "already consumed",
    );
    expect(requests).toHaveLength(1);
  });

  it.each([undefined, { body: null }])(
    "moves the body to a request built from another one, options %j",
    async (init) => {
      const requests: WebRequest[] = [];
      const fetch = createPortableFetch(async (request) => {
        requests.push(request);
        return { status: 200, headers: {}, body: "" };
      });
      const source = new PortableRequest("https://fixture.invalid/items", {
        method: "POST",
        body: "one item",
      });
      const spare = source.clone();
      expect(source.bodyUsed).toBe(false);
      // A construction that fails leaves the body where it was.
      expect(() => new PortableRequest(source, { ...init, method: "GET" })).toThrow(TypeError);
      expect(source.bodyUsed).toBe(false);
      const replaced = new PortableRequest(source, { body: "other" });
      expect(source.bodyUsed).toBe(false);
      expect(await replaced.text()).toBe("other");

      await fetch(new PortableRequest(source, init) as unknown as Request);
      expect(source.bodyUsed).toBe(true);
      await expect(fetch(source as unknown as Request)).rejects.toThrow("already consumed");
      expect(() => new PortableRequest(source, init)).toThrow("already consumed");
      expect(requests.map(({ body }) => body)).toEqual(["one item"]);
      expect(spare.bodyUsed).toBe(false);
      expect(await spare.text()).toBe("one item");
    },
  );

  it("keeps missing and empty bodies distinct through method changes and clones", async () => {
    const requests: WebRequest[] = [];
    const fetch = createPortableFetch(async (request) => {
      requests.push(request);
      return { status: 200, headers: {}, body: "" };
    });
    const url = "https://fixture.invalid/form";
    const empty = new PortableRequest(url, { method: "POST", body: "" });
    const absent = new PortableRequest(url, { method: "POST" });
    expect(await absent.text()).toBe("");
    expect(absent.bodyUsed).toBe(false);
    await fetch(absent.clone() as unknown as Request, { method: "GET" });
    await fetch(empty.clone() as unknown as Request);
    expect(requests[0]).not.toHaveProperty("body");
    expect(requests[1].body).toBe("");
    expect(() => new PortableRequest(empty, { method: "GET" })).toThrow(TypeError);
    await expect(fetch(empty as unknown as Request, { method: "GET" })).rejects.toThrow(TypeError);
    expect(requests).toHaveLength(2);
  });

  it("preserves a bare content type and explains the missing boundary once", async () => {
    const requests: WebRequest[] = [];
    const fetch = createPortableFetch(async (request) => {
      requests.push(request);
      return { status: 200, headers: {}, body: "" };
    });
    const form = new PortableFormData();
    form.append("field", "sample-value");
    const url = "https://fixture.invalid/form";
    const init = { method: "POST", body: form as unknown as FormData };
    await fetch(url, init);
    const headers = { "Content-Type": "multipart/form-data; boundary=ok" };
    await fetch(url, { ...init, headers });
    expect(warnings.count("C22_FETCH_BODY")).toBe(0);
    headers["Content-Type"] = "multipart/form-data";
    await fetch(url, { ...init, headers });
    const request = new PortableRequest(url, { ...init, headers });
    await fetch(request.clone() as unknown as Request);
    expect(requests).toHaveLength(4);
    for (const sent of requests.slice(2)) {
      expect(sent.headers["content-type"]).toBe("multipart/form-data");
      expect(sent.body).toContain("sample-value");
    }
    expect(warnings.count("C22_FETCH_BODY")).toBe(1);
    expect(warnings.all().join(" ")).not.toContain("sample-value");
  });

  it("respects a caller's multipart header and rejects files before transport", async () => {
    const transport = vi.fn(async (_request: WebRequest) => ({
      status: 200,
      headers: {},
      body: "",
    }));
    const fetch = createPortableFetch(transport);
    const url = "https://fixture.invalid/form";
    const form = new PortableFormData();
    form.append("first", "hello");
    const type = 'multipart/form-data; boundary="custom"';
    const init = {
      method: "POST",
      headers: { "Content-Type": type },
      body: form as unknown as FormData,
    };
    await fetch(url, init);
    expect(transport.mock.calls[0][0].headers["content-type"]).toBe(type);
    expect(transport.mock.calls[0][0].body).toContain("--custom--\r\n");
    form.append("file", { uri: "file:///test" });
    expect(() => new PortableRequest(url, init)).toThrow(/C22_FETCH_BODY.*file uploads/);
    await expect(fetch(url, init)).rejects.toThrow(/C22_FETCH_BODY.*file uploads/);
    expect(transport).toHaveBeenCalledTimes(1);
  });

  it("uses the actual boundary in a cloned request with other quoted parameters", async () => {
    const requests: WebRequest[] = [];
    const fetch = createPortableFetch(async (request) => {
      requests.push(request);
      return { status: 200, headers: {}, body: "" };
    });
    const type = 'multipart/form-data; note="a; boundary=wrong"; BOUNDARY = "a:b"; charset=utf-8';
    const form = new PortableFormData();
    form.append("tag", "value");
    const request = new PortableRequest("https://fixture.invalid/form", {
      method: "POST",
      headers: { "Content-Type": type },
      body: form as unknown as FormData,
    });
    await fetch(request.clone() as unknown as Request);
    expect(requests[0].headers["content-type"]).toBe(type);
    expect(requests[0].body).toBe(
      '--a:b\r\nContent-Disposition: form-data; name="tag"\r\n\r\nvalue\r\n--a:b--\r\n',
    );
    expect(await request.text()).toBe(requests[0].body);
  });

  it.each(["", '""', '"unfinished', "one; boundary=two"])(
    "does not dispatch a form with a malformed boundary %s",
    async (boundary) => {
      const transport = vi.fn(async () => ({ status: 200, headers: {}, body: "" }));
      const fetch = createPortableFetch(transport);
      const url = "https://fixture.invalid/form";
      const init = {
        method: "POST",
        headers: { "Content-Type": "multipart/form-data; boundary=" + boundary },
        body: new PortableFormData() as unknown as FormData,
      };
      expect(() => new PortableRequest(url, init)).toThrow("C22_FETCH_BODY");
      await expect(fetch(url, init)).rejects.toThrow("C22_FETCH_BODY");
      expect(transport).not.toHaveBeenCalled();
    },
  );

  it("publishes a standard timeout reason once and retires its timer", async () => {
    vi.useFakeTimers();
    try {
      const signal = PortableAbortSignal.timeout(25),
        listener = vi.fn();
      signal.addEventListener("abort", listener, { once: true });
      await vi.advanceTimersByTimeAsync(24);
      expect(signal.aborted).toBe(false);
      await vi.advanceTimersByTimeAsync(1);
      expect(signal.aborted).toBe(true);
      expect(signal.reason).toMatchObject({ name: "TimeoutError" });
      expect(listener).toHaveBeenCalledTimes(1);
      expect(vi.getTimerCount()).toBe(0);
      expect(() => PortableAbortSignal.timeout(-1)).toThrow(RangeError);
    } finally {
      vi.useRealTimers();
    }
  });
  it("splits long AbortSignal deadlines into bounded native timers", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date", "performance"] });
    const set = vi.spyOn(globalThis, "setTimeout");
    try {
      const nativeLimit = 2_147_483_647;
      const signal = PortableAbortSignal.timeout(nativeLimit + 25);
      const onabort = vi.fn();
      signal.addEventListener("abort", onabort, { once: true });
      await vi.advanceTimersByTimeAsync(nativeLimit);
      expect(signal.aborted).toBe(false);
      expect(set.mock.calls.map(([, delay]) => delay)).toEqual([nativeLimit, 25]);
      await vi.advanceTimersByTimeAsync(24);
      expect(signal.aborted).toBe(false);
      await vi.advanceTimersByTimeAsync(1);
      expect(signal.reason).toMatchObject({ name: "TimeoutError" });
      expect(onabort).toHaveBeenCalledOnce();
      expect(vi.getTimerCount()).toBe(0);
      const cancelled = PortableAbortSignal.timeout(nativeLimit + 25);
      cancelled.abort("closed");
      expect(cancelled.reason).toBe("closed");
      expect(vi.getTimerCount()).toBe(0);
      expect(() => PortableAbortSignal.timeout(Number.MAX_SAFE_INTEGER + 1)).toThrow(RangeError);
    } finally {
      set.mockRestore();
      vi.useRealTimers();
    }
  });
  it.each(["initial", "rearm", "missing handle"] as const)(
    "cancels a real portable fetch when timeout scheduling fails at %s",
    async (phase) => {
      vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date", "performance"] });
      const schedule = globalThis.setTimeout;
      const set = vi
        .spyOn(globalThis, "setTimeout")
        .mockImplementation((callback, delay, ...args) => {
          if (delay === 25) {
            if (phase === "missing handle") return undefined as never;
            throw Error("timeout scheduler unavailable");
          }
          return schedule(callback, delay, ...args);
        });
      let signal: PortableAbortSignal | undefined;
      try {
        const nativeLimit = 2_147_483_647;
        signal = PortableAbortSignal.timeout(phase === "rearm" ? nativeLimit + 25 : 25);
        const send = vi.fn(() => new Promise<never>(() => {}));
        const fetch = createPortableFetch(send);
        const result = fetch("https://fixture.invalid/", {
          signal: signal as unknown as AbortSignal,
        }).catch((error: unknown) => error);
        if (phase === "rearm") await vi.advanceTimersByTimeAsync(nativeLimit);
        expect(signal.aborted).toBe(true);
        expect(signal.reason).toMatchObject({ name: "AbortError" });
        expect(await result).toBe(signal.reason);
        expect(send).toHaveBeenCalledTimes(phase === "rearm" ? 1 : 0);
        expect(warnings.count("RNR_ABORT_TIMEOUT")).toBe(1);
        expect(vi.getTimerCount()).toBe(0);
      } finally {
        signal?.abort();
        set.mockRestore();
        vi.useRealTimers();
      }
    },
  );
  it.each(["initial", "rearm"] as const)(
    "keeps the scheduled abort deadline when the performance clock fails at %s",
    (phase) => {
      const now = vi.fn(() => 0);
      if (phase === "rearm") now.mockReturnValueOnce(0);
      now.mockImplementationOnce(() => {
        throw Error("performance clock unavailable");
      });
      vi.stubGlobal("performance", { now });
      const scheduled: Array<() => void> = [];
      const set = vi.spyOn(globalThis, "setTimeout").mockImplementation((callback) => {
        scheduled.push(() => callback());
        return {} as ReturnType<typeof setTimeout>;
      });
      try {
        const nativeLimit = 2_147_483_647;
        const signal = PortableAbortSignal.timeout(nativeLimit + 25);
        expect(signal.aborted).toBe(false);
        scheduled.shift()!();
        expect(signal.aborted).toBe(false);
        expect(set.mock.calls.map(([, delay]) => delay)).toEqual([nativeLimit, 25]);
        scheduled.shift()!();
        expect(signal.reason).toMatchObject({ name: "TimeoutError" });
        expect(warnings.count("RNR_ABORT_TIMEOUT_CLOCK")).toBe(1);
        expect(scheduled).toEqual([]);
      } finally {
        set.mockRestore();
        vi.unstubAllGlobals();
      }
    },
  );
  it("does not dispatch when aborted while an existing Request body is being read", async () => {
    const controller = new PortableAbortController();
    let finish!: (body: string) => void;
    let sends = 0;
    const fetch = createPortableFetch(async () => {
      sends++;
      return { status: 200, headers: {}, body: "" };
    });
    const request = {
      url: "https://fixture.invalid/write",
      method: "POST",
      signal: controller.signal,
      clone: () => ({
        text: () =>
          new Promise<string>((resolve) => {
            finish = resolve;
          }),
      }),
    };
    const result = fetch(request as unknown as Request);
    controller.abort();
    finish("late body");
    await expect(result).rejects.toMatchObject({ name: "AbortError" });
    expect(sends).toBe(0);
  });
  it("settles an aborted fetch while its cloned request body remains pending", async () => {
    vi.useFakeTimers();
    try {
      const controller = new PortableAbortController();
      const remove = vi.spyOn(controller.signal, "removeEventListener");
      const transport = vi.fn(async () => ({ status: 200, headers: {}, body: "" }));
      const fetch = createPortableFetch(transport);
      let failBody!: (reason: Error) => void;
      const body = new Promise<string>((_resolve, reject) => {
        failBody = reject;
      });
      const request = {
        url: "https://fixture.invalid/upload",
        method: "POST",
        signal: controller.signal,
        clone: () => ({ text: () => body }),
      };
      const rejected = vi.fn();
      const pending = fetch(request as unknown as Request);
      void pending.catch(rejected);
      controller.abort();
      await vi.advanceTimersByTimeAsync(0);
      expect(rejected).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({ name: "AbortError" }),
      );
      expect(remove).toHaveBeenCalledOnce();
      expect(transport).not.toHaveBeenCalled();
      failBody(new Error("body failed after cancellation"));
      await vi.advanceTimersByTimeAsync(0);
      expect(rejected).toHaveBeenCalledOnce();
    } finally {
      vi.useRealTimers();
    }
  });

  it("round-trips API URLs, repeated search parameters, relative routes and packaged URIs without Node globals", () => {
    const target: Record<string, unknown> = {},
      release = installWebRuntime(undefined, target);
    const URLImpl = target.URL as typeof URL;
    const url = new URLImpl(
      "../api/videos?a=one+two&a=%E2%9C%93",
      "http://[::1]:8080/detail/movie/1",
    );
    expect(url.href).toBe("http://[::1]:8080/detail/api/videos?a=one+two&a=%E2%9C%93");
    expect(url.searchParams.getAll("a")).toEqual(["one two", "✓"]);
    url.searchParams.set("token", "a/b+c&d");
    expect(new URLImpl(url.href).searchParams.get("token")).toBe("a/b+c&d");
    expect(new URLImpl("pkg:/images/icon.png").pathname).toBe("/images/icon.png");
    release();
    expect(Object.keys(target)).toEqual([]);
  });
  it("lets app modules capture WebSocket before requesting an unavailable connection", async () => {
    vi.useFakeTimers();
    const target: Record<string, unknown> = {};
    const release = installWebRuntime(undefined, target);
    const successor = installWebRuntime(undefined, target);
    try {
      release();
      const Socket = target.WebSocket as typeof WebSocket;
      expect(typeof Socket).toBe("function");
      expect(Socket.OPEN).toBe(1);
      expect(warnings.count("C22_WEBSOCKET")).toBe(0);
      const socket = new Socket("wss://fixture.invalid/realtime");
      const open = vi.fn();
      const error = vi.fn(() => socket.close());
      const close = vi.fn();
      const removed = vi.fn();
      socket.onopen = open;
      socket.onerror = error;
      socket.addEventListener("close", close);
      socket.addEventListener("close", removed);
      socket.removeEventListener("close", removed);
      expect(socket.readyState).toBe(Socket.CONNECTING);
      expect(() => socket.send("payload")).toThrow(/connecting/i);
      expect(error).not.toHaveBeenCalled();
      await vi.runOnlyPendingTimersAsync();
      expect(socket.readyState).toBe(Socket.CLOSED);
      expect(open).not.toHaveBeenCalled();
      expect(error).toHaveBeenCalledOnce();
      expect(close).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({ code: 1006, wasClean: false }),
      );
      expect(removed).not.toHaveBeenCalled();
      expect(warnings.count("C22_WEBSOCKET")).toBe(1);
    } finally {
      successor();
      vi.useRealTimers();
    }
    expect(Object.hasOwn(target, "WebSocket")).toBe(false);
  });

  it("preserves a WebSocket supplied by the host", () => {
    const WebSocket = vi.fn();
    const target = { WebSocket };
    const release = installWebRuntime(undefined, target);
    expect(target.WebSocket).toBe(WebSocket);
    release();
    expect(target.WebSocket).toBe(WebSocket);
  });

  it("installs the matching search parameter class and keeps the Roku blob fallback", () => {
    const target: Record<string, unknown> = {};
    const release = installWebRuntime(undefined, target);
    const URLImpl = target.URL as typeof URL;
    const SearchParams = target.URLSearchParams as typeof URLSearchParams;
    const url = new URLImpl("https://fixture.invalid/?a=1&a=2");

    expect(url.searchParams).toBeInstanceOf(SearchParams);
    url.searchParams.delete("a", "1");
    expect(url.search).toBe("?a=2");
    expect(URLImpl.canParse("/relative")).toBe(false);
    expect(() => URLImpl.createObjectURL(new Blob())).toThrow("Cannot create URL for blob!");
    expect(() => URLImpl.revokeObjectURL("blob:fixture")).not.toThrow();
    const href = Object.getOwnPropertyDescriptor(URLImpl.prototype, "href");
    expect(href?.enumerable).toBe(true);
    expect([href?.get?.name, href?.set?.name]).toEqual(["get href", "set href"]);
    expect(Object.keys(URLImpl)).toEqual(["parse", "canParse"]);
    expect(SearchParams.prototype[Symbol.iterator]).toBe(SearchParams.prototype.entries);
    expect(Object.keys(SearchParams.prototype)).toContain("size");
    release();
  });
  it("replaces and restores a non-configurable global that a classic script declared", () => {
    // A top-level `function Request` in the channel's script, like the Roku SDK's.
    function Request() {}
    const target: Record<string, unknown> = {};
    Object.defineProperty(target, "Request", {
      value: Request,
      writable: true,
      enumerable: true,
      configurable: false,
    });
    const release = installWebRuntime(undefined, target);
    expect(target.Request).toBe(PortableRequest);
    expect(typeof target.URL).toBe("function");
    release();
    expect(target.Request).toBe(Request);
    expect(Object.keys(target)).toEqual(["Request"]);
  });
  it("normalizes iterable headers, clones bodies and enforces single consumption", async () => {
    const headers = new PortableHeaders([
      ["X-Fixture", " first "],
      ["x-fixture", "second"],
    ]);
    expect(headers.get("X-FIXTURE")).toBe("first, second");
    expect([...new PortableHeaders(headers)]).toEqual([["x-fixture", "first, second"]]);
    expect(() => headers.set("bad\nkey", "value")).toThrow();
    expect(() => headers.set("good", "bad\rvalue")).toThrow();
    const response = PortableResponse.json({ label: "✓" });
    const copy = response.clone();
    expect(await response.json()).toEqual({ label: "✓" });
    await expect(response.text()).rejects.toThrow("already consumed");
    expect(await copy.text()).toBe('{"label":"✓"}');
    expect(() => response.clone()).toThrow("already consumed");
  });
  it("passes methods, headers and UTF-8 text through a transport rather than losing fetch init", async () => {
    const requests: WebRequest[] = [];
    const fetch = createPortableFetch(async (request) => {
      requests.push(request);
      return {
        status: 200,
        headers: { "Content-Type": "application/json" },
        body: '{"ok":true}',
        url: "https://fixture.invalid/api/write",
        redirected: false,
      };
    });
    const request = new PortableRequest("https://fixture.invalid/api/write", {
      method: "POST",
      body: "✓",
      headers: [["X-Key", "fixture"]],
    });
    const response = await fetch(request as unknown as Request);
    expect(requests[0]).toMatchObject({
      method: "POST",
      body: "✓",
      headers: { "x-key": "fixture" },
    });
    expect(await response.json()).toEqual({ ok: true });
    expect(response.headers.get("content-type")).toBe("application/json");
    expect(response.url).toBe("https://fixture.invalid/api/write");
    expect(response.redirected).toBe(false);
  });
  it("lets an explicit null signal detach a previously aborted Request", async () => {
    const controller = new PortableAbortController();
    controller.abort("source cancelled");
    const source = new PortableRequest("https://fixture.invalid/api", {
      signal: controller.signal as unknown as AbortSignal,
    });
    const detached = new PortableRequest(source, { signal: null });
    expect(source.signal.aborted).toBe(true);
    expect(detached.signal.aborted).toBe(false);
    const transport = vi.fn(async (_request: WebRequest) => ({
      status: 200,
      headers: {},
      body: "ok",
    }));
    const fetch = createPortableFetch(transport);
    await expect(fetch(source as unknown as Request)).rejects.toBe("source cancelled");
    await expect(fetch(source as unknown as Request, { signal: null })).resolves.toMatchObject({
      status: 200,
    });
    expect(transport).toHaveBeenCalledTimes(1);
    expect(transport.mock.calls[0][0].signal).toBeUndefined();
  });

  it("preserves an explicit null abort reason before or during a request", async () => {
    const transport = vi.fn(() => new Promise<never>(() => {}));
    const fetch = createPortableFetch(transport);
    const before = new PortableAbortController();
    before.abort(null);
    await expect(
      fetch("https://fixture.invalid", { signal: before.signal as unknown as AbortSignal }),
    ).rejects.toBeNull();
    expect(transport).not.toHaveBeenCalled();
    const during = new PortableAbortController();
    const pending = fetch("https://fixture.invalid", {
      signal: during.signal as unknown as AbortSignal,
    });
    during.abort(null);
    await expect(pending).rejects.toBeNull();
    expect(transport).toHaveBeenCalledOnce();
  });
  it("cancels immediately, ignores a late response and removes the forwarding listener", async () => {
    let finish!: (value: { status: number; headers: {}; body: string }) => void;
    const controller = new PortableAbortController();
    let adds = 0,
      removes = 0,
      events = 0;
    const signal = controller.signal;
    const add = signal.addEventListener.bind(signal),
      remove = signal.removeEventListener.bind(signal);
    signal.addEventListener = (...args) => {
      adds++;
      add(...args);
    };
    signal.removeEventListener = (...args) => {
      removes++;
      remove(...args);
    };
    signal.addEventListener("abort", () => events++, { once: true });
    const fetch = createPortableFetch(
      () =>
        new Promise((resolve) => {
          finish = resolve;
        }),
    );
    const result = fetch("https://fixture.invalid/api/wait", {
      signal: signal as unknown as AbortSignal,
    });
    controller.abort();
    controller.abort();
    await expect(result).rejects.toMatchObject({ name: "AbortError" });
    finish({ status: 200, headers: {}, body: "late" });
    await Promise.resolve();
    expect(events).toBe(1);
    expect(adds).toBe(2);
    expect(removes).toBe(1);
    const neverSent = createPortableFetch(() => {
      throw Error("should not send");
    });
    await expect(
      neverSent("https://fixture.invalid/api", {
        signal: signal as unknown as AbortSignal,
      }),
    ).rejects.toMatchObject({ name: "AbortError" });
  });
  it("observes cancellation when a transport aborts and throws before returning a promise", async () => {
    const controller = new PortableAbortController();
    const failure = new Error("transport unavailable");
    const signal = controller.signal;
    const remove = vi.spyOn(signal, "removeEventListener");
    const fetch = createPortableFetch(() => {
      controller.abort();
      throw failure;
    });

    await expect(
      fetch("https://fixture.invalid/api", { signal: signal as unknown as AbortSignal }),
    ).rejects.toBe(failure);
    expect(remove).toHaveBeenCalledExactlyOnceWith("abort", expect.any(Function));
  });
});

it("retains Request security policies across cloning and rejects unsupported policies before dispatch", async () => {
  const transport = vi.fn(async () => ({ status: 200, headers: {}, body: "ok" }));
  const fetch = createPortableFetch(transport);
  for (const init of [{ redirect: "error" }, { redirect: "manual" }] as RequestInit[]) {
    const request = new PortableRequest("https://fixture.invalid/api", init);
    await expect(fetch(request.clone() as unknown as Request)).rejects.toThrow();
  }
  expect(transport).not.toHaveBeenCalled();
  // Credentials "include" has no cookie jar to use: the request goes out without cookies.
  await expect(
    fetch(new PortableRequest("https://fixture.invalid/api", { credentials: "include" }) as never),
  ).resolves.toHaveProperty("status", 200);
  expect(transport).toHaveBeenCalledOnce();
  transport.mockClear();
  const strict = new PortableRequest("https://fixture.invalid/api", { redirect: "error" });
  expect(new PortableRequest(strict).clone()).toMatchObject({
    redirect: "error",
    credentials: "same-origin",
  });
  await expect(
    fetch(strict as unknown as Request, { redirect: "follow", credentials: "omit" }),
  ).resolves.toHaveProperty("status", 200);
  expect(transport).toHaveBeenCalledOnce();
});
it("preserves ordinary fetch response reads when the transport has no redirect metadata", async () => {
  class XMLHttpRequest {
    readonly responseURL = "https://fixture.invalid/xhr";
  }
  const target = { XMLHttpRequest } as Record<string, unknown>;
  const release = installWebRuntime(
    async () => ({ status: 200, headers: {}, body: "fixture" }),
    target,
  );
  try {
    const fetch = target.fetch as typeof globalThis.fetch;
    const response = await fetch("https://fixture.invalid/source#fragment");
    const clone = response.clone();
    for (const value of [response, clone]) {
      expect(value.redirected).toBe(false);
      expect(value.url).toBe("https://fixture.invalid/source");
      expect(await value.text()).toBe("fixture");
    }
    expect(target.XMLHttpRequest).toBe(XMLHttpRequest);
    expect(new (target.XMLHttpRequest as typeof XMLHttpRequest)().responseURL).toBe(
      "https://fixture.invalid/xhr",
    );
  } finally {
    release();
  }
});

it("keeps a verified transport's redirect status and final URL through cloning", async () => {
  const url = "https://fixture.invalid/final";
  const fetch = createPortableFetch(async () => ({
    status: 200,
    headers: {},
    body: "fixture",
    redirected: true,
    url,
  }));
  const response = await fetch("https://fixture.invalid/start");
  for (const value of [response, response.clone()]) {
    expect(value.redirected).toBe(true);
    expect(value.url).toBe(url);
  }
  const synthetic = new PortableResponse("fixture");
  expect(synthetic.redirected).toBe(false);
  expect(synthetic.url).toBe("");
});

it("refuses URL credentials before a transport can observe them", async () => {
  const transport = vi.fn(async () => ({ status: 200, headers: {}, body: "ok" }));
  await expect(
    createPortableFetch(transport)("https://name:secret@fixture.invalid/api"),
  ).rejects.toThrow();
  expect(transport).not.toHaveBeenCalled();
});

it("carries inherited strict policy and text request data only to an explicitly capable transport", async () => {
  const transport = Object.assign(
    vi.fn(async (_request: WebRequest) => ({ status: 200, headers: {}, body: "ok" })),
    {
      redirectModes: ["follow", "error"] as const,
    },
  );
  const fetch = createPortableFetch(transport);
  const request = new PortableRequest("https://fixture.invalid/api/queue", {
    method: "PUT",
    redirect: "error",
    credentials: "omit",
    headers: { "X-Fixture": "owned" },
    body: "{}",
  });
  await expect(fetch(request.clone() as unknown as Request)).resolves.toHaveProperty("status", 200);
  expect(transport).toHaveBeenCalledExactlyOnceWith(
    expect.objectContaining({
      method: "PUT",
      redirect: "error",
      headers: { "x-fixture": "owned" },
      body: "{}",
    }),
  );
});

it("removes a URL fragment before dispatch and strict final-URL comparison", async () => {
  const transport = Object.assign(
    vi.fn(async (_request: WebRequest) => ({
      status: 200,
      headers: {},
      body: "ok",
      url: "https://fixture.invalid/api",
    })),
    { redirectModes: ["error"] as const },
  );
  await expect(
    createPortableFetch(transport)("https://fixture.invalid/api#local", { redirect: "error" }),
  ).resolves.toHaveProperty("status", 200);
  expect(transport.mock.calls[0]?.[0]).toMatchObject({
    url: "https://fixture.invalid/api",
    redirect: "error",
  });
});

it("does not manufacture an empty GET body when forwarding a portable Request", async () => {
  const transport = Object.assign(
    vi.fn(async (_request: WebRequest) => ({ status: 200, headers: {}, body: "ok" })),
    { redirectModes: ["error"] as const },
  );
  const fetch = createPortableFetch(transport);
  await fetch(
    new PortableRequest("https://fixture.invalid/api", { redirect: "error" }) as unknown as Request,
  );
  expect(transport.mock.calls[0]?.[0]).not.toHaveProperty("body");
  expect(() => new PortableRequest("https://fixture.invalid/api", { body: "" })).toThrow(TypeError);
  await expect(
    fetch("https://fixture.invalid/api", { body: "", redirect: "error" }),
  ).rejects.toThrow(TypeError);
  expect(transport).toHaveBeenCalledTimes(1);
});

it("freezes admitted redirect modes and refuses unsupported or malformed policy before IO", async () => {
  const modes: Array<"follow" | "error"> = ["follow"];
  const transport = Object.assign(
    vi.fn(async () => ({ status: 200, headers: {}, body: "ok" })),
    { redirectModes: modes },
  );
  const fetch = createPortableFetch(transport);
  modes.push("error");
  await expect(fetch("https://fixture.invalid", { redirect: "error" })).rejects.toMatchObject({
    code: "C22_FETCH_REDIRECT",
  });
  await expect(
    fetch("https://fixture.invalid", { redirect: "sometimes" as RequestRedirect }),
  ).rejects.toThrow(TypeError);
  expect(transport).not.toHaveBeenCalled();
});

it("rejects a redirect result or a changed final URL when the caller requires error mode", async () => {
  for (const response of [
    { status: 307, headers: {}, body: "" },
    { status: 200, headers: {}, body: "", url: "https://another.invalid/api" },
  ]) {
    const transport = Object.assign(
      vi.fn(async () => response),
      { redirectModes: ["error"] as const },
    );
    await expect(
      createPortableFetch(transport)("https://fixture.invalid/api", { redirect: "error" }),
    ).rejects.toThrow(TypeError);
  }
});

it("truncates fractional AbortSignal timeout durations to whole milliseconds", async () => {
  vi.useFakeTimers();
  try {
    const signal = PortableAbortSignal.timeout(1500.5);
    await vi.advanceTimersByTimeAsync(1499);
    expect(signal.aborted).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    expect(signal.reason).toMatchObject({ name: "TimeoutError" });
  } finally {
    vi.useRealTimers();
  }
});
