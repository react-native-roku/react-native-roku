/**
 * The vocabulary of every coverage.ts in this package, and the counting rule.
 *
 *   works        does what the library documents
 *   partial      does part of it; the note says what is missing
 *   not-on-roku  does nothing on Roku, or is absent on purpose; the note says why
 */
export type Status = "works" | "partial" | "not-on-roku";
export interface Entry {
  readonly status: Status;
  /** Required for "partial" and "not-on-roku". */
  readonly note?: string;
}
export type Table = Readonly<Record<string, Entry>>;

export const works: Entry = { status: "works" };
export const partial = (note: string): Entry => ({ status: "partial", note });
export const no = (note: string): Entry => ({ status: "not-on-roku", note });

export function count(table: Table): Record<Status | "total", number> {
  const result = { works: 0, partial: 0, "not-on-roku": 0, total: 0 };
  for (const entry of Object.values(table)) {
    result[entry.status] += 1;
    result.total += 1;
  }
  return result;
}
