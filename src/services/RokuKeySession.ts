import type {
  NativeKeyRoute,
  NativeRemoteEvent,
  NativeRemoteKey,
} from "../react-native/NativeInput";
const keys: Readonly<Record<string, NativeRemoteKey>> = {
  up: "up",
  down: "down",
  left: "left",
  right: "right",
  OK: "select",
  enter: "select",
  back: "back",
  play: "playPause",
  rewind: "rewind",
  fastforward: "fastForward",
  replay: "instantReplay",
  options: "options",
};
/** Firmware reports repeated presses without a separate repeat flag. */
export class RokuKeySession {
  private readonly held = new Set<NativeRemoteKey>();
  get isPressed(): boolean {
    return this.held.size > 0;
  }
  /** `route` says what the render-thread router already did with the key. */
  handle(
    key: string,
    press: boolean,
    dispatch: (event: NativeRemoteEvent) => boolean,
    route?: NativeKeyRoute,
  ): boolean {
    const mapped = keys[key];
    if (!mapped) return false;
    const phase = press ? (this.held.has(mapped) ? "repeat" : "down") : "up";
    if (press) this.held.add(mapped);
    else this.held.delete(mapped);
    return dispatch(route ? { key: mapped, phase, route } : { key: mapped, phase });
  }
  reset(): void {
    this.held.clear();
  }
}
