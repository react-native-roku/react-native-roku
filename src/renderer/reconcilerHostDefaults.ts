/** SceneGraph hosts issue their commits without waiting for React resources. */
export const reconcilerHostDefaults = {
  extraDevToolsConfig: null,
  bindToConsole(method: string, args: unknown[]): () => void {
    // React uses this hook to replay a captured server log when it renders.
    const write = (console as unknown as Record<string, unknown>)[method];
    return () => {
      if (typeof write === "function") Reflect.apply(write, console, args);
    };
  },
  maySuspendCommit: () => false,
  maySuspendCommitOnUpdate: () => false,
  maySuspendCommitInSyncRender: () => false,
  preloadInstance: () => true,
  startSuspendingCommit: () => undefined,
  suspendInstance: () => undefined,
  suspendOnActiveViewTransition: () => undefined,
  waitForCommitToBeReady: () => null,
  getSuspendedCommitReason: () => null,
};
