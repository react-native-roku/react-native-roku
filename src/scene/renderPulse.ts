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
  let pendingSince = 0;
  let restore: ReturnType<typeof setTimeout> | undefined;
  let wave: RevealWave = [];
  const followUps = new Set<ReturnType<typeof setTimeout>>();
  const due: RevealWave[] = [];
  let recent:
    { start: number; timer: ReturnType<typeof setTimeout>; masks: RevealWave } | undefined;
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
    // Each reveal still repaints immediately. A follow-up repaints the whole
    // screen, so adjacent waves can share it. Bound the delay from the first
    // reveal so continuous scrolling cannot postpone the repaint forever.
    const now = Date.now();
    let start = now;
    if (
      recent &&
      now >= recent.start &&
      now - recent.start <= 2 * (restoreDelayMs + revealWindowMs)
    ) {
      clearTimeout(recent.timer);
      followUps.delete(recent.timer);
      start = recent.start;
      candidates = recent.masks.concat(candidates);
    }
    const timer = setTimeout(() => {
      if (recent?.timer === timer) recent = undefined;
      followUps.delete(timer);
      due.push(candidates);
      schedule();
    }, followUpDelayMs);
    recent = { start, timer, masks: candidates };
    followUps.add(timer);
  };
  function flushWave() {
    pending = undefined;
    const candidates = takeWave();
    if (candidates) startWave(candidates);
    else schedule();
  }
  function schedule() {
    if (closed || pending !== undefined || restore !== undefined) return;
    while (due.length) {
      if (visible(due.shift()!)) {
        begin(true);
        return;
      }
    }
    if (!wave.length) return;
    pendingSince = Date.now();
    pending = setTimeout(flushWave, revealWindowMs);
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
    // Allow a later batch to carry the pulse at least 16 ms after the
    // latest reveal. Keep the original deadline if no batch qualifies.
    joinBatch() {
      if (closed || pending === undefined || Date.now() - pendingSince < 16) return;
      clearTimeout(pending);
      flushWave();
    },
    afterMaskReveal(isVisible: () => boolean) {
      if (closed) return;
      if (pending !== undefined) pendingSince = Date.now();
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
      recent = undefined;
      due.length = 0;
      wave = [];
    },
  };
}
