/**
 * Builders for the payloads of the library's native events, and the track
 * choosing rules. Pure logic, no React. Shapes follow
 * src/specs/VideoNativeComponent.ts, because src/Video.tsx reads
 * `event.nativeEvent`.
 */

/** What Roku's decoder reported about a failure. Only bounded numbers and a category. */
export interface NativeErrorDetails {
  readonly nativeCode?: number;
  readonly internalCode?: number;
  readonly drmCode?: number;
  readonly category?: "http" | "drm" | "mediaerror" | "mediaplayer";
  readonly clipId?: number;
  readonly ignored?: boolean;
}

export interface AudioTrack {
  readonly index: number;
  readonly title?: string;
  readonly language?: string;
  readonly type?: string;
  readonly selected: boolean;
}
export interface TextTrack {
  readonly index: number;
  readonly title?: string;
  readonly language?: string;
  readonly selected: boolean;
}

/** `{type, value}` as `src/Video.tsx` sends it; the value is always a string there. */
export interface SelectedTrack {
  readonly type?: string;
  readonly value?: string | number;
}

export const loadStartEvent = (uri: string, type: string, isNetwork: boolean) => ({
  isNetwork,
  type,
  uri,
});

export const progressEvent = (
  currentTime: number,
  duration: number | undefined,
  ranges: ReadonlyArray<readonly [number, number]> | undefined,
) => ({
  currentTime,
  // With download ranges, the end of the range holding the playhead; without, the playhead.
  playableDuration:
    ranges?.find(([start, end]) => start <= currentTime && currentTime <= end)?.[1] ??
    (ranges ? 0 : currentTime),
  seekableDuration: duration ?? 0,
});

export const seekEvent = (currentTime: number, seekTime: number) => ({ currentTime, seekTime });
export const bufferEvent = (isBuffering: boolean) => ({ isBuffering });
export const playbackStateEvent = (isPlaying: boolean, isSeeking: boolean) => ({
  isPlaying,
  isSeeking,
});
export const playbackRateEvent = (isPlaying: boolean) => ({ playbackRate: isPlaying ? 1 : 0 });

export function loadEvent(input: {
  readonly currentTime: number;
  readonly duration: number;
  readonly audioTracks: readonly AudioTrack[];
  readonly textTracks: readonly TextTrack[];
}) {
  return {
    currentTime: input.currentTime,
    duration: input.duration,
    // Roku does not report the decoded size.
    naturalSize: { width: 0, height: 0, orientation: "landscape" as const },
    audioTracks: input.audioTracks,
    textTracks: input.textTracks,
    videoTracks: [] as never[],
  };
}

/** The error event for a failure Roku's decoder reported. */
export function errorEvent(details: NativeErrorDetails | undefined) {
  const code = details?.nativeCode;
  const parts = [
    code === undefined ? undefined : `code ${code}`,
    details?.category,
    details?.internalCode === undefined ? undefined : `internal ${details.internalCode}`,
  ].filter(Boolean);
  return {
    error: {
      errorString: `Roku video playback failed${parts.length ? ` (${parts.join(", ")})` : ""}`,
      ...(code === undefined ? {} : { errorCode: String(code), code }),
      ...(details?.category ? { domain: details.category } : {}),
      ...(details ? { roku: details } : {}),
    },
  };
}

/** The error event for a problem found before the decoder was involved (bad address, DRM, ...). */
export function hostErrorEvent(message: string, code?: string) {
  return {
    error: {
      errorString: message,
      ...(code ? { errorCode: code } : {}),
      domain: "react-native-roku",
    },
  };
}

/** Roku's error for content that ended before it played anything. */
export const endedBeforePlayingEvent = (format: string) => ({
  error: {
    errorCode: "ROKU_VIDEO",
    errorString: `Roku ${format.toUpperCase()} ended before playback started`,
  },
});

// --- Audio tracks -----------------------------------------------------------

interface RokuAudioTrack {
  readonly Track?: string;
  readonly Language?: string;
  readonly Name?: string;
  readonly Format?: string;
}

export const rokuAudioTracks = (value: unknown): readonly RokuAudioTrack[] =>
  Array.isArray(value) ? value.filter((item) => item && typeof item === "object") : [];

export const describeAudioTracks = (
  tracks: readonly RokuAudioTrack[],
  current: unknown,
): AudioTrack[] =>
  tracks.map((track, index) => ({
    index,
    ...(track.Name ? { title: track.Name } : {}),
    ...(track.Language ? { language: track.Language } : {}),
    ...(track.Format ? { type: track.Format } : {}),
    selected: current !== undefined && track.Track === current,
  }));

/** Roku reports three-letter languages, including bibliographic variants (`eng`, `fre`). */
export function audioLanguageMatches(native: string | undefined, requested: string): boolean {
  if (!native || !requested) return false;
  if (native.toLowerCase() === requested) return true;
  try {
    return new Intl.Locale(native).language === new Intl.Locale(requested).language;
  } catch {
    const first = native.toLowerCase().split("-")[0] ?? "";
    const second = requested.split("-")[0] ?? "";
    return first === second || (second.length === 2 && first.startsWith(second));
  }
}

/** The Roku track id for the library's `selectedAudioTrack`, or `undefined` for "leave it". */
export function chooseAudioTrack(
  tracks: readonly RokuAudioTrack[],
  selected: SelectedTrack | undefined,
): string | undefined {
  if (!selected || selected.type === "system" || selected.type === "disabled") return undefined;
  const value = String(selected.value ?? "").toLowerCase();
  const track =
    selected.type === "index"
      ? tracks[Number(selected.value)]
      : selected.type === "title"
        ? tracks.find((item) => item.Name?.toLowerCase() === value)
        : selected.type === "language"
          ? tracks.find((item) => audioLanguageMatches(item.Language, value))
          : undefined;
  return track?.Track;
}

// --- Text tracks ------------------------------------------------------------

export interface RokuTextTrack {
  readonly id: string;
  readonly language?: string;
  readonly title?: string;
}

export function rokuTextTracks(value: unknown): readonly RokuTextTrack[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((entry: unknown) => {
    if (!entry || typeof entry !== "object") return [];
    const { TrackName, Language, Description } = entry as Record<string, unknown>;
    if (typeof TrackName !== "string" || !TrackName) return [];
    return [
      {
        id: TrackName,
        ...(typeof Language === "string" && Language ? { language: Language } : {}),
        ...(typeof Description === "string" && Description ? { title: Description } : {}),
      },
    ];
  });
}

function languageRank(offered: string | undefined, requested: string): number {
  if (!offered || !requested) return 0;
  if (offered.toLowerCase() === requested) return 3;
  try {
    const have = new Intl.Locale(offered);
    const want = new Intl.Locale(requested);
    if (have.language !== want.language) return 0;
    // A requested script or region narrows the match; a plain language accepts any.
    if ((want.script || want.region) && have.maximize().script !== want.maximize().script) return 0;
    return have.region && have.region === want.region ? 2 : 1;
  } catch {
    const [language, ...parts] = offered.toLowerCase().split("-");
    const [desiredLanguage, ...desiredParts] = requested.split("-");
    const script = parts.find((part) => /^[a-z]{4}$/.test(part));
    const desiredScript = desiredParts.find((part) => /^[a-z]{4}$/.test(part));
    return language === desiredLanguage && (!desiredScript || script === desiredScript) ? 1 : 0;
  }
}

/** The Roku track id for the library's `selectedTextTrack`, or `undefined` for none. */
export function chooseTextTrack(
  tracks: readonly RokuTextTrack[],
  selection: SelectedTrack | undefined,
): string | undefined {
  if (!selection) return undefined;
  const type = selection.type;
  if (type === "index") {
    const index = Number(selection.value);
    return Number.isInteger(index) ? tracks[index]?.id : undefined;
  }
  if (type !== "language" && type !== "title") return undefined;
  const value = String(selection.value ?? "").toLowerCase();
  if (type === "title") return tracks.find((track) => track.title?.toLowerCase() === value)?.id;
  let best: string | undefined;
  let rank = 0;
  for (const track of tracks) {
    const candidate = languageRank(track.language, value);
    if (candidate > rank) {
      rank = candidate;
      best = track.id;
    }
  }
  return best;
}

export const describeTextTracks = (
  tracks: readonly RokuTextTrack[],
  active: string | undefined,
): TextTrack[] =>
  tracks.map(({ id, ...metadata }, index) => ({ index, ...metadata, selected: id === active }));
