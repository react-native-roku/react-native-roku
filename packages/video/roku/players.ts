/**
 * The table of mounted players, by the node handle (`reactTag`) the library's
 * JavaScript gets from `findNodeHandle(ref)`. The native view (RCTVideo.tsx)
 * adds its player when it mounts and removes it when it goes away; the native
 * module (VideoManager.ts) looks players up to run commands.
 */

/** What a command can ask a mounted video to do. */
export interface RokuPlayer {
  /** Seconds. Roku seeks to the exact time; a tolerance is not used. */
  seek(time: number, tolerance?: number): void;
  setPaused(paused: boolean): void;
  /** 0 mutes; Roku has no level control for a single video, so anything else is full volume. */
  setVolume(volume: number): void;
  /** Replaces what is playing; `undefined` clears it. Takes the library's internal source object. */
  setSource(source?: object): void;
  /** Resolves 0 before the first position of the current source. */
  getCurrentPosition(): Promise<number>;
}

const players = new Map<number, RokuPlayer>();

/** Adds a player. The returned function removes it, unless a newer player took the tag. */
export function registerPlayer(tag: number, player: RokuPlayer): () => void {
  players.set(tag, player);
  return () => {
    if (players.get(tag) === player) players.delete(tag);
  };
}

export function playerFor(tag: number): RokuPlayer | undefined {
  return players.get(tag);
}

export function playerCount(): number {
  return players.size;
}

/** Test hook. */
export function clearPlayers(): void {
  players.clear();
}
