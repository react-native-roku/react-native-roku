/** The module counts of the generated large app. */
export declare const largeAppShape: Readonly<Record<string, number>>;
export declare const largeAppModules: number;
/** Writes the generated app's modules into `directory`; returns them by relative path. */
export declare function writeLargeApp(
  directory: string,
  options?: { readonly lazy?: boolean },
): Map<string, string>;
