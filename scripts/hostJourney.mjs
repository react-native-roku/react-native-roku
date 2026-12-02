// Injected only into the north-star harness. A scan of an older runtime keeps
// using its own RecordingSceneGraph without depending on the focus model.
import { sendTimedKey, timedKeyBridge, timedSelectClock } from "./journeyTiming.mjs";
import { hostResponses } from "./hostResponses.mjs";
import { hostStorage } from "./hostStorage.mjs";
import { RoutedSceneGraph } from "../src/testing/FocusRouterModel.ts";
import { RokuKeySession } from "../src/services/RokuKeySession.ts";
import { RouterSelectHold, routeOf } from "../src/scene/focusRouterEvent.ts";
import { FontResources } from "../src/layout/FontResources.ts";
import { fontAssets } from "north-star-packaged-fonts";
import { runJourneys, validateJourneys, planJourneys } from "./lab/journeys.mjs";
import { labFocusSelector } from "./lab/ecp.mjs";

const deviceKeys = {
  Up: "up",
  Down: "down",
  Left: "left",
  Right: "right",
  Select: "OK",
  Back: "back",
  Play: "play",
  Rev: "rewind",
  Fwd: "fastforward",
  Info: "options",
};
const sleep = (ms) => new Promise((done) => setTimeout(done, ms));

// The SDK host supplies viewport, fonts and labFocus when mounting the frontend.
// Give that same frontend its packaged resources on the recording host.
export function createNorthStarScenario(config, document, keyHandlerClaimsFocus) {
  let mounted,
    observation,
    exited = false;
  const keys = new RokuKeySession();
  const timing = config.deviceTiming;
  const timers = new Set();
  const later = (work, ms) => {
    const timer = setTimeout(() => {
      timers.delete(timer);
      work();
    }, ms);
    timers.add(timer);
  };
  const clock =
    timing && config.focusEngine === true ? timedSelectClock(timing.keyHoldMs) : undefined;
  const hold =
    clock &&
    new RouterSelectHold((serial) => {
      later(() => {
        const result = clock.confirm(serial);
        if (result) later(() => hold.confirmation(result), timing.renderLatencyMs);
      }, timing.renderLatencyMs);
    });
  const dispatch = (event) =>
    keys.handle(
      event.key,
      event.press,
      (intent) => {
        const selectTiming =
          intent.key === "select" ? hold?.timing(event, intent.phase) : undefined;
        const handled = mounted.remote(selectTiming ? { ...intent, selectTiming } : intent);
        if (!handled && intent.key === "back" && intent.phase === "down") exited = true;
        return handled;
      },
      routeOf(event),
    );
  const transport = timing
    ? {
        classicHandler: config.focusEngine !== true,
        render: (work) => later(work, timing.renderLatencyMs),
        observeFocus: (work) => later(work, timing.focusSettleMs),
      }
    : undefined;
  const deadlines = new WeakMap();
  const bridge = timing && timedKeyBridge(dispatch, later);
  const scene = new RoutedSceneGraph(
    bridge
      ? (event) => bridge(event, deadlines.get(event) ?? Date.now() + timing.renderLatencyMs)
      : dispatch,
    transport,
  );
  if (config.focusEngine !== true) scene.publishFocusTable = undefined;
  // For a JS-only navigator with no physically focused child, the candidate's
  // own initial focus claim decides whether the SDK can deliver a key.
  if (timing && config.focusEngine !== true) {
    const claimsFocus = keyHandlerClaimsFocus(config);
    transport.render(() => {
      if (!scene.router.physical) scene.router.onRouter = claimsFocus;
    });
  } else scene.router.focusLost();
  const resources = new FontResources(scene, {}, { ...config.fonts, assets: fontAssets });
  const driver = {
    now: Date.now,
    sleep,
    async focus() {
      scene.router.flush();
      const native = scene.router.physical?.fields.id ?? null;
      if (exited) return null;
      return config.labFocus ? labFocusSelector(config.labFocus, native, observation) : native;
    },
    async key(name) {
      const key = deviceKeys[name];
      if (timing) {
        await sendTimedKey(
          (press, elapsedMs, physicalTime) => {
            const event = scene.router.press(key, press);
            deadlines.set(event, physicalTime + timing.renderLatencyMs);
            if (key === "OK" && clock) Object.assign(event, clock.edge(press, elapsedMs));
            scene.router.flush();
          },
          timing,
          sleep,
        );
        // Let the last key-up traverse the bridge before the next journey step.
        await sleep(timing.renderLatencyMs);
        return;
      }
      for (const press of [true, false]) {
        scene.router.press(key, press);
        scene.router.flush();
        await sleep(1);
      }
    },
  };
  const responses = hostResponses(config.hostStorage?.http);
  return {
    scene,
    storage: hostStorage(config.hostStorage),
    options: {
      ...(responses ? { webTransport: responses } : {}),
      labFocus: config.labFocus,
      viewport: config.viewport,
      requestExit() {
        exited = true;
      },
    },
    fontAsset: (style) => resources.fontAsset(style),
    log(tag, payload) {
      if (tag === "RNR_LAB_FOCUS") {
        try {
          observation = JSON.parse(payload);
        } catch {
          observation = undefined;
        }
      }
    },
    async run(app) {
      mounted = app;
      if (!document) return;
      validateJourneys(document);
      if (!timing) {
        const deadline = Date.now() + 2500;
        while (!(await driver.focus()) && Date.now() < deadline) await sleep(25);
      }
      try {
        return await runJourneys(document, planJourneys(document, config.journeyNames), driver);
      } finally {
        for (const timer of timers) clearTimeout(timer);
      }
    },
  };
}
