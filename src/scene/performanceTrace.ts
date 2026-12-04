import type { SceneTreeElement } from "../renderer/sceneElements";
import type { SceneGraphPort } from "./sceneGraph.types";

declare const __RNR_STARTUP_TRACE__: boolean;

const flag = "__rnrStartupTrace";
const defined = typeof __RNR_STARTUP_TRACE__ !== "undefined";
// The application bundle is compiled with the build's defines and evaluates before the
// host starts. The Roku SDK compiles the host separately, without them, so a traced
// bundle publishes the setting for the host's copy of this module.
if (defined && __RNR_STARTUP_TRACE__) (globalThis as Record<string, unknown>)[flag] = true;

/**
 * Logs `RNR_T <phase> <ms>` for benchmarks/startup.mjs when the channel was built with
 * RNR_STARTUP_TRACE=1. Other builds define the constant false and never log.
 */
export function startupMark(phase: string): void {
  if (defined ? __RNR_STARTUP_TRACE__ : (globalThis as Record<string, unknown>)[flag] === true)
    console.log("RNR_T " + phase + " " + Date.now());
}

type SlotState = "visible" | "covered" | undefined;

// Compiled out of ordinary builds. Both engines share the clock and wire format.
let traces: WeakMap<SceneGraphPort, ReturnType<typeof createTrace>> | undefined;
let rasterOwners: WeakMap<object, string> | undefined;

export function performanceTrace(port: SceneGraphPort): ReturnType<typeof createTrace> {
  const byPort = (traces ??= new WeakMap());
  let trace = byPort.get(port);
  if (!trace) {
    trace = createTrace();
    byPort.set(port, trace);
  }
  return trace;
}

export function performanceMark(name: string, details: string, at = Date.now()) {
  console.log(`RNR_T ${name} ${details} ${at}`);
}

export function traceFocus(phase: "issued" | "acknowledged", id: string, via: string, at?: number) {
  performanceMark(`focus-${phase}`, `id=${traceId(id)} via=${via}`, at);
}

export function traceId(id: string) {
  return encodeURIComponent(id.replace(/[\uD800-\uDFFF]/gu, "\uFFFD"));
}

export function traceRasterRequest(request: object, node: SceneTreeElement) {
  const owners = [];
  for (let at: SceneTreeElement | undefined = node; at; at = at.parent) {
    const id = at.props.layout?.id;
    if (id) owners.unshift(traceId(id));
  }
  (rasterOwners ??= new WeakMap()).set(request, owners.length ? owners.join("/") : node.type);
}

export function rasterRequestOwner(request: object) {
  return rasterOwners?.get(request) ?? "provider";
}

function createTrace() {
  const slots = new Map<object, () => SlotState>();
  let preparing = false;
  let previousPending = 0;

  const checkpoint = (source: "plan-start" | "plan" | "commit" | "slot" | "key") => {
    let pending = Number(preparing);
    for (const [slot, state] of slots) {
      const status = state();
      if (!status) slots.delete(slot);
      else if (status === "visible") pending++;
    }
    if (source === "slot" && pending === previousPending) return;
    previousPending = pending;
    performanceMark(pending ? "screen-pending" : "settled", `source=${source} pending=${pending}`);
  };

  return {
    checkpoint,
    watch(slot: object, state: () => SlotState) {
      slots.set(slot, state);
    },
    complete(slot: object) {
      slots.delete(slot);
      checkpoint("slot");
    },
    planStarted() {
      preparing = true;
      checkpoint("plan-start");
    },
    planApplied() {
      preparing = false;
      checkpoint("plan");
    },
  };
}
