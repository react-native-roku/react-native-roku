/** SceneGraph hosts issue their commits without waiting for React resources. */
export const reconcilerHostDefaults = {
  extraDevToolsConfig: null,
  // React calls this for each deleted host instance. SceneGraph releases its
  // nodes during removal, so this hook has no cleanup work.
  detachDeletedInstance: Function.prototype as () => void,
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

/** React can report any thrown value. Root error listeners receive an Error. */
export function reconcilerError(value: unknown): Error {
  return value instanceof Error
    ? value
    : new Error(typeof value === "string" ? value : "React threw a non-Error value", {
        cause: value,
      });
}
