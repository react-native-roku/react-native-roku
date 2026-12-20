export type FontFamilyGroups = Readonly<
  Record<
    string,
    {
      readonly normal?: Readonly<Record<string, string>>;
      readonly italic?: Readonly<Record<string, string>>;
    }
  >
>;
export declare function bundledFontFamily(uri: string): string;
export declare function prepareFontFamilies(
  assets: Readonly<Record<string, string>>,
  families?: FontFamilyGroups,
): FontFamilyGroups;
export declare function fontFaceFamily(
  family: string,
  style: { readonly fontWeight?: unknown; readonly fontStyle?: unknown },
  assets: Readonly<Record<string, string>>,
  families: FontFamilyGroups,
  /** Where undeclared system names ("System", "sans-serif", ...) draw. */
  defaultFamily?: string,
): string;
/** The declared weight CSS font matching picks for a requested one, or undefined when none is declared. */
export declare function nearestFontWeight(
  requested: string,
  declared: readonly string[],
): string | undefined;
