// Test helper for device-lock.test.mjs: takes the device lock like the lab commands do,
// prints `ran`, optionally waits for stdin to close (HOLD=1) and exits with EXIT.
import { holdDeviceLock } from "../benchmarks/navigation/deviceLock.mjs";

const locked = await holdDeviceLock();
if (locked !== undefined) {
  process.exitCode = locked;
} else {
  console.log(`ran held=${process.env.RNR_DEVICE_LOCK_HELD ? 1 : 0}`);
  if (process.env.HOLD) await new Promise((done) => process.stdin.on("end", done).resume());
  process.exitCode = Number(process.env.EXIT ?? 0);
}
