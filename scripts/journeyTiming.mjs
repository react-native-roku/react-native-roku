/** Timing inputs for a recording host journey. Values are simulated milliseconds. */
export function journeyTiming(overrides = {}) {
  const defaults = {
    keyHoldMs: 50,
    firstRepeatMs: 450,
    repeatMs: 90,
    focusSettleMs: 75,
    renderLatencyMs: 32,
  };
  if (!overrides || typeof overrides !== "object" || Array.isArray(overrides))
    throw Error("Device timing needs a JSON object");
  for (const [key, value] of Object.entries(overrides)) {
    if (!Object.hasOwn(defaults, key)) throw Error("Unknown device timing parameter: " + key);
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

/** Send the physical phases of one tap or hold. Repeat deadlines are relative
 * to the press so a slow JS callback does not stretch the configured cadence. */
export async function sendTimedKey(emit, timing, sleep, now = Date.now) {
  const start = now();
  const until = (offset) => sleep(Math.max(0, start + offset - now()));
  emit(true);
  for (let offset = timing.firstRepeatMs; offset < timing.keyHoldMs; offset += timing.repeatMs) {
    await until(offset);
    emit(true);
  }
  await until(timing.keyHoldMs);
  emit(false);
}
