export interface CompatibilityApi {
  status: string;
  members: string[];
  props: string[];
  openProps: boolean;
  limitations?: string;
  /** Device journeys that exercised this API; not a qualification. */
  deviceJourneys?: string[];
}
export interface CompatibilityModule {
  adapter: string;
  source: string;
  version: string;
  limitations: string;
  contracts: string[];
  device: string;
  exports: Record<string, CompatibilityApi>;
}
export declare const compatibility: {
  schema: string;
  modules: Record<string, CompatibilityModule>;
  contracts: Record<string, { tests: string[]; scope: string }>;
  deviceJourneys?: Record<
    string,
    {
      summary: string;
      device: { model: string; firmware: string; sdk: string };
      evidence: string[];
    }
  >;
};
export declare function discoverAdapterSurface(
  root: string,
  modules?: Record<string, CompatibilityModule>,
): Record<string, Record<string, { members: string[]; props: string[]; openProps: boolean }>>;
export declare function auditCompatibility(options: {
  root: string;
  files: string[];
  libraries?: Record<string, unknown>;
  sourceOnly?: boolean;
  workspacePrefixes?: string[];
  /** Stores each file's findings by its bytes, path and audit inputs. */
  cache?: {
    enabled: boolean;
    get(key: string): Buffer | undefined;
    put(key: string, data: string | Buffer): void;
  };
}): {
  schema: string;
  status: string;
  deviceQualified: boolean;
  imports: Array<{ module: string }>;
  dynamic: unknown[];
  violations: Array<{ id: string; file: string; line: number; message: string; context: string }>;
  limitations: string[];
};
