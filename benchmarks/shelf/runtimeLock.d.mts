/** Pin the renderer in a supplied fixture lock. */
export declare function pinRuntimeArchive(lock: string, archivePath: string): string;
/** Choose a frozen graph from the renderer dependencies and pin the archive. */
export declare function fixtureLock(archivePath: string): string;
