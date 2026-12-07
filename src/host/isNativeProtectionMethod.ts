const protectionAction =
  /authenticat|attest|biometric|passkey|encrypt|decrypt|verif(?:y|ication)|credential|integrity|(?:ssl|tls|certificate|publicKey)Pin/i;
const protectionVerb = /^(?:pin|sign|unlock)(?:$|[A-Z_])/;
const availabilityQuery =
  /^(?:is|has|supports)[A-Z]\w*(?:Available|Supported|Enabled|Enrolled)(?:Async)?$/;

/** A missing module must refuse calls that ask it to enforce or verify protection. */
export function isNativeProtectionMethod(name: string): boolean {
  return (
    !availabilityQuery.test(name) && (protectionVerb.test(name) || protectionAction.test(name))
  );
}
