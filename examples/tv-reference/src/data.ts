import type { ImageSource } from "react-native-roku/image";
import poster0 from "./assets/poster-0.png";
import poster1 from "./assets/poster-1.png";
import poster2 from "./assets/poster-2.png";
import poster3 from "./assets/poster-3.png";
import poster4 from "./assets/poster-4.png";
import poster5 from "./assets/poster-5.png";
import poster6 from "./assets/poster-6.png";
import poster7 from "./assets/poster-7.png";
import backdrop0 from "./assets/backdrop-0.png";
import backdrop1 from "./assets/backdrop-1.png";
import backdrop2 from "./assets/backdrop-2.png";
import avatar0 from "./assets/avatar-0.png";
import avatar1 from "./assets/avatar-1.png";
import avatar2 from "./assets/avatar-2.png";
import avatar3 from "./assets/avatar-3.png";

/**
 * Everything here is deterministic: the same titles, the same artwork and the
 * same delays on every run, so a timing difference between two runs comes from
 * the renderer and not from the data.
 */
export type Item = {
  readonly id: string;
  readonly title: string;
  readonly subtitle: string;
  readonly synopsis: string;
  readonly art: ImageSource;
  readonly backdrop: ImageSource;
};
export type Person = { readonly name: string; readonly role: string; readonly avatar: ImageSource };

const posters = [poster0, poster1, poster2, poster3, poster4, poster5, poster6, poster7];
const backdrops = [backdrop0, backdrop1, backdrop2];
export const avatars = [avatar0, avatar1, avatar2, avatar3];
export const profiles = ["Alex", "Sam", "Kids", "Guest"];

export const rowTitles = [
  "Continue watching",
  "Recently added ✨ 新着",
  "Because you watched",
  "Staff picks スタッフ",
  "Short stories",
];
const words = ["Harbor", "Lantern", "Winter", "Meridian", "Static", "Orchard", "Signal", "Paper"];
const nouns = ["Lights", "Atlas", "Hours", "Letters", "Garden", "Engine", "Voyage", "Archive"];
export const columns = 14;

export type CatalogRows = readonly (readonly Item[])[];

export const rows: CatalogRows = rowTitles.map((_, row) =>
  Array.from({ length: columns }, (_, column) => {
    const index = row * columns + column;
    // Every fifth title is long enough to wrap onto a second line.
    const long = index % 5 === 4 ? " and the Quiet Years Before the Long Night" : "";
    const title = `${words[index % words.length]} ${nouns[(index * 3) % nouns.length]}${long}`;
    return {
      id: `item-${row}-${column}`,
      title,
      subtitle: `${2008 + (index % 17)} · ${88 + (index % 6) * 9} min`,
      synopsis:
        `${title} follows a small crew through one long season. ` +
        "Episodes run about an hour and end on a question the next one answers. " +
        "Subtitles in several languages are included.",
      art: posters[index % posters.length],
      backdrop: backdrops[index % backdrops.length],
    };
  }),
);

export const cast: readonly Person[] = [
  { name: "Mira Kest", role: "LEAD 主演", avatar: avatars[0] },
  { name: "Dov Alder", role: "SUPPORTING", avatar: avatars[1] },
  { name: "Ines Ray", role: "SUPPORTING", avatar: avatars[2] },
  { name: "Tomas Hale", role: "GUEST 🎬", avatar: avatars[3] },
];

/** Delays of the simulated server, in milliseconds. */
export const delays = { rowStep: 90, rowFirst: 120, details: 150, supporting: 450, related: 900 };

/** Resolve `value` after `ms`, on the app's own timers. */
export function later<T>(value: T, ms: number): Promise<T> {
  return new Promise((resolve) => setTimeout(() => resolve(value), ms));
}

export const loadRow = (row: number, catalog = rows) =>
  later(catalog[row], delays.rowFirst + delays.rowStep * row);
export const loadDetails = (item: Item) => later({ synopsis: item.synopsis }, delays.details);
export const loadSupporting = () => later(cast, delays.supporting);
export const loadRelated = (item: Item, catalog = rows) => {
  const row = Number(item.id.split("-")[1]);
  return later(catalog[(row + 1) % catalog.length].slice(0, 10), delays.related);
};
