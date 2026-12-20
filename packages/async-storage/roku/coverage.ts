/**
 * What @react-native-async-storage/async-storage 2.2.0's native boundary does on Roku.
 *
 * Every method of the library's native module spec (src/NativeAsyncStorageModule.ts) is
 * listed here as:
 *
 *   works        does what the library documents
 *   partial      does part of it; the note says what is missing
 *   not-on-roku  does nothing on Roku; the note says why
 *
 * RNCAsyncStorage.test.mjs reads the spec file of the installed library and fails when a
 * method is missing here, so a new upstream method shows up as a failing test. The counts
 * are the library's Roku health number (scripts/library-health.mjs in react-native-roku).
 */
export type Status = "works" | "partial" | "not-on-roku";
export interface Entry {
  readonly status: Status;
  /** Required for "partial" and "not-on-roku". */
  readonly note?: string;
}

const works: Entry = { status: "works" };

/** Methods of the `RNCAsyncStorage` native module. */
export const methods: Readonly<Record<string, Entry>> = {
  multiGet: works,
  multiSet: works,
  multiRemove: works,
  multiMerge: works,
  getAllKeys: works,
  clear: works,
};
