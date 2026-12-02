import type { SelectedTrack } from "./reactNativeVideo";

interface RokuTextTrack {
  readonly id: string;
  readonly language?: string;
  readonly title?: string;
}

export interface TextTrack {
  readonly index: number;
  readonly language?: string;
  readonly title?: string;
  readonly selected: boolean;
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
    // Compare scripts when a requested script or region gives us one. A
    // neutral language request can accept any script in the reported order.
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

export function chooseTextTrack(
  tracks: readonly RokuTextTrack[],
  selection: SelectedTrack | undefined,
): string | undefined {
  if (!selection) return undefined;
  const type = selection.type;
  if (type === "index") {
    const index = selection.value;
    return typeof index === "number" && Number.isInteger(index) ? tracks[index]?.id : undefined;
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
  tracks.map(({ id, ...metadata }, index) => ({
    index,
    ...metadata,
    selected: id === active,
  }));
