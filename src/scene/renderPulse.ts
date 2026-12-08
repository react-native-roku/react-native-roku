const revealWindowMs = 32;
const restoreDelayMs = 100;
const followUpDelayMs = 1_000;

type RevealWave = (() => boolean)[];

export function createRenderPulse(
  write: (colour: string) => void,
  report: (error: unknown) => void,
  trace?: (phase: "start" | "restore", count: number) => void,
) {
  let pending: ReturnType<typeof setTimeout> | undefined;
  let restore: ReturnType<typeof setTimeout> | undefined;
  let wave: RevealWave = [];
  const followUps = new Set<ReturnType<typeof setTimeout>>();
  const due: RevealWave[] = [];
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
  const visible = (candidates: RevealWave) => candidates.some((isVisible) => isVisible());
  const takeWave = () => {
    const candidates = wave;
    wave = [];
    return visible(candidates) ? candidates : undefined;
  };
  const startWave = (candidates: RevealWave) => {
    begin(true);
    const timer = setTimeout(() => {
      followUps.delete(timer);
      due.push(candidates);
      schedule();
    }, followUpDelayMs);
    followUps.add(timer);
  };
  function schedule() {
    if (closed || pending !== undefined || restore !== undefined) return;
    while (due.length) {
      if (visible(due.shift()!)) {
        begin(true);
        return;
      }
    }
    if (!wave.length) return;
    pending = setTimeout(() => {
      pending = undefined;
      const candidates = takeWave();
      if (candidates) startWave(candidates);
      else schedule();
    }, revealWindowMs);
  }

  return {
    now() {
      if (closed || restore !== undefined) return;
      clearTimeout(pending);
      pending = undefined;
      const candidates = takeWave();
      if (candidates) startWave(candidates);
      else begin(false);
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
      for (const timer of followUps) clearTimeout(timer);
      followUps.clear();
      due.length = 0;
      wave = [];
    },
  };
}
