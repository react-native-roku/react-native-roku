export declare function reactNavigationLeaf(
  specifier: string,
  importer: string,
  root?: string,
  fileOrder?: ReturnType<typeof import("./resolution.mjs").readPlatformFileOrder>,
): string | null;
