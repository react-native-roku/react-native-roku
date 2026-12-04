const revealWindowMs = 32;
const restoreDelayMs = 100;

export function createRenderPulse(
  write: (colour: string) => void,
  report: (error: unknown) => void,
  trace?: (phase: "start" | "restore", count: number) => void,
) {
  let pending: ReturnType<typeof setTimeout> | undefined;
  let restore: ReturnType<typeof setTimeout> | undefined;
  let wave: (() => boolean)[] = [];
  let closed = false;
  let maskRepaintPulses = 0;

  const setColour = (colour: string) => {
    try {
      write(colour);
      return true;
    } catch (error) {
      report(error);
      return false;
    }
  };
  const begin = (forMasks: boolean) => {
    const counted = setColour("0x00000001") && forMasks;
    if (counted) {
      maskRepaintPulses++;
      trace?.("start", maskRepaintPulses);
    }
    restore = setTimeout(() => {
      restore = undefined;
      if (setColour("0x00000000") && counted) trace?.("restore", maskRepaintPulses);
      schedule();
    }, restoreDelayMs);
  };
  const visibleWave = () => {
    const ready = wave.some((isVisible) => isVisible());
    wave = [];
    return ready;
  };
  function schedule() {
    if (closed || !wave.length || pending !== undefined || restore !== undefined) return;
    pending = setTimeout(() => {
      pending = undefined;
      if (visibleWave()) begin(true);
    }, revealWindowMs);
  }

  return {
    now() {
      if (closed || restore !== undefined) return;
      clearTimeout(pending);
      pending = undefined;
      begin(visibleWave());
    },
    afterMaskReveal(isVisible: () => boolean) {
      if (closed) return;
      wave.push(isVisible);
      schedule();
    },
    get maskRepaintPulses() {
      return maskRepaintPulses;
    },
    close() {
      closed = true;
      clearTimeout(pending);
      clearTimeout(restore);
      wave = [];
    },
  };
}
