import { rows, type Item } from "../src/data";

type CatalogRows = readonly (readonly Item[])[];

export const soakSeed = 1729;

const places = ["Harbor", "Forest", "Valley", "Island", "Summit", "Canyon", "Garden", "Market"];
const themes = [
  "Lanterns",
  "Letters",
  "Voyages",
  "Stories",
  "Shadows",
  "Signals",
  "Secrets",
  "Whispers",
];
const events = [
  "find a map to a town that only appears when the tide recedes",
  "bring home a box of recordings from a pilot who never returned",
  "follow a strange signal from an abandoned mountain observatory",
  "try to trace a letter that arrived decades after it was posted",
];

/** Keep row geometry, focus IDs and artwork stable while every catalog gets unique text. */
export function soakRows(cycle: number, seed = soakSeed): CatalogRows {
  let state = (seed ^ Math.imul(cycle, 0x9e3779b1)) >>> 0;
  const next = (length: number) => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return (state >>> 16) % length;
  };
  return rows.map((row, rowIndex) =>
    row.map((item, column) => {
      const token = `${cycle}-${rowIndex + 1}-${column + 1}`;
      const long = (rowIndex * row.length + column) % 5 === 4;
      const title = `${places[next(places.length)]} ${themes[next(themes.length)]} ${token}${
        long ? " from the Last Days of the Long Season" : ""
      }`;
      return {
        ...item,
        title,
        synopsis:
          `In ${title}, a small crew will ${events[next(events.length)]}. ` +
          "Episodes run about an hour and end on a question the next one answers.",
      };
    }),
  );
}
