const protectionAction =
  /authenticat|attest|biometric|passkey|encrypt|decrypt|verif(?:y|ication)|credential|integrity|(?:ssl|tls|certificate|publicKey)Pin/i;
const protectionVerb = /^(?:pin|sign|unlock)(?:$|[A-Z_])/;
const statusOrCleanup =
  /^(?:is|has|can|supports|cancel|stop|clear|remove|delete|reset|signIn|signOut)(?:$|[A-Z_])|^add(?:[A-Z_].*)?Listeners?(?:Async)?$/;

export function isNativeStatusOrCleanupMethod(name: string): boolean {
  return statusOrCleanup.test(name);
}

/** A missing module must refuse calls that ask it to enforce or verify protection. */
export function isNativeProtectionMethod(name: string): boolean {
  return (
    !isNativeStatusOrCleanupMethod(name) &&
    (protectionVerb.test(name) || protectionAction.test(name))
  );
}
