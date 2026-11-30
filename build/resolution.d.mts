export declare const rokuSourceVariants: readonly string[];
export declare function resolveRokuSource(base: string): string | null;
export declare function resolveRokuRelative(importer: string, specifier: string): string | null;
export declare function resolveSourceVariants(
  base: string,
  variants: readonly string[],
): string | null;
