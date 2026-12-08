export declare const rokuSourceVariants: readonly string[];
type SourceOrder = Partial<Record<"app" | "dependencies", readonly string[]>>;
export declare function readPlatformFileOrder(
  value: unknown,
  path?: string,
): SourceOrder | undefined;
export declare function appPlatformFileOrder(root: string): SourceOrder | undefined;
export declare function resolveRokuSource(base: string, order?: SourceOrder): string | null;
export declare function resolveRokuRelative(
  importer: string,
  specifier: string,
  order?: SourceOrder,
): string | null;
export declare function resolveSourceVariants(
  base: string,
  variants: readonly string[],
): string | null;
