/** Timing inputs for a recording host journey. Delays and key holds are simulated milliseconds. */
export function journeyTiming(overrides = {}) {
  const defaults = {
    keyHoldMs: 50,
    firstRepeatMs: 450,
    repeatMode: "cadence",
    repeatMs: 90,
    focusSettleMs: 75,
    renderLatencyMs: 32,
    rasterLatencyMs: 0,
  };
  if (!overrides || typeof overrides !== "object" || Array.isArray(overrides))
    throw Error("Device timing needs a JSON object");
  for (const [key, value] of Object.entries(overrides)) {
    if (!Object.hasOwn(defaults, key)) throw Error("Unknown device timing parameter: " + key);
    if (key === "repeatMode") {
      if (value !== "edges" && value !== "cadence") throw Error("Invalid device timing repeatMode");
      continue;
    }
    if (
      !Number.isSafeInteger(value) ||
      value < 0 ||
      value > 2147483647 ||
      (value === 0 && (key === "repeatMs" || key === "firstRepeatMs"))
    )
      throw Error("Invalid device timing in milliseconds: " + key);
  }
  return { ...defaults, ...overrides };
}

/** Model the render-thread Select clock. A blocked JS thread can receive key-up
 * late even though the physical press ended at its scheduled time. */
export function timedSelectClock(holdMs, now = Date.now) {
  let serial = 0,
    pressedAt;
  return {
    edge(press, elapsedMs) {
      if (press && elapsedMs === 0) {
        serial++;
        pressedAt = now();
      }
      if (pressedAt === undefined) return;
      if (!press) pressedAt = undefined;
      return { selectserial: serial, heldms: elapsedMs };
    },
    confirm(requestedSerial) {
      if (requestedSerial !== serial || pressedAt === undefined) return;
      const heldms = now() - pressedAt;
      if (heldms >= 0 && heldms < holdMs) return { confirmedselect: serial, heldms };
    },
  };
}

/** The render thread keeps accepting keys while JS is busy. An edge whose
 * bridge delay already elapsed belongs ahead of any later JS timer. Preserve
 * FIFO if the timer for an earlier edge is also waiting for JS to resume. */
export function timedKeyBridge(dispatch, later, now = Date.now) {
  const pending = [];
  return (event, deadline) => {
    pending.push({ event, deadline });
    const flush = () => {
      while (pending.length && pending[0].deadline <= deadline) {
        dispatch(pending.shift().event);
      }
    };
    const remaining = deadline - now();
    if (remaining > 0) later(flush, remaining);
    else flush();
  };
}

/** Send the physical phases of one tap or hold. Repeat deadlines are relative
 * to the press so a slow JS callback does not stretch the configured cadence. */
export async function sendTimedKey(emit, timing, sleep, now = Date.now) {
  const start = now();
  const until = (offset) => {
    const remaining = start + offset - now();
    if (remaining > 0) return sleep(remaining);
  };
  emit(true, 0, start);
  if (timing.repeatMode !== "edges") {
    for (let offset = timing.firstRepeatMs; offset < timing.keyHoldMs; offset += timing.repeatMs) {
      await until(offset);
      emit(true, offset, start + offset);
    }
  }
  await until(timing.keyHoldMs);
  emit(false, timing.keyHoldMs, start + timing.keyHoldMs);
}
