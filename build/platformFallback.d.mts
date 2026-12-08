export declare const defaultFallbackPlatforms: readonly string[];
export declare function readPlatformFallback(value: unknown, path?: string): string[];
export declare function appFallbackPlatforms(root: string): string[];
export declare function resolveFallbackSource(
  base: string,
  platforms: readonly string[],
  options?: { native?: boolean },
): string | null;
export declare function resolveBrowserApiSibling(
  file: string,
  platforms: readonly string[],
  order?: { dependencies?: readonly string[] },
): string | null;
export declare function bareImportBases(specifier: string, fromDirectory: string): string[];
export declare function createFallbackReporter(root: string): {
  reset(): void;
  report(
    file: string,
    specifier: string,
    importer?: string,
    browserApi?: boolean,
  ): string | undefined;
};
