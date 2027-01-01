/** Compile trusted native factories from an installed library or its source checkout. */
export function loadBinding(directory?: string): {
  modules: Record<string, (platform?: unknown) => unknown>;
  components: Record<string, (platform?: unknown) => unknown>;
  warnings: readonly string[];
};
