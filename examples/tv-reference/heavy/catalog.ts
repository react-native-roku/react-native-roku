import { rows, type Item } from "../src/data";

export const seed = 1729;
export const homeRowSizes = [10, 9, 8, 13, 7, 17] as const;
export const relatedRowSizes = [12, 12] as const;

function choice(index: number) {
  return ((Math.imul(index + seed, 1664525) + 1013904223) >>> 0) >>> 11;
}

function catalog(rowSizes: readonly number[], start: number) {
  let next = start;
  return rowSizes.map((length) =>
    Array.from({ length }, () => {
      const index = next++;
      const art = rows[0][choice(index) % 8];
      const title = `Archive ${index + 1} · ${art.title}`;
      return {
        id: `archive-${index + 1}`,
        title,
        subtitle: `Edition ${index + 1} · ${82 + (index % 33)} min`,
        synopsis: `${title} follows a survey team between distant harbors. The crew maps a new passage by tracing a signal across the islands, a route that only opens once every season.`,
        art: art.art,
        backdrop: art.backdrop,
      } satisfies Item;
    }),
  );
}

export const homeRows = catalog(homeRowSizes, 0);
export const relatedRows = catalog(relatedRowSizes, 100);

export const homeWaves = [140, 245, 355, 465, 585, 735].map((ms, i) => ms + (choice(i) % 36));
export const detailWaves = [120, 230, 360, 500, 640, 820].map(
  (ms, i) => ms + (choice(i + 12) % 36),
);
