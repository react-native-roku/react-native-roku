/**
 * Expo's Babel preset replaces `process.env.EXPO_OS` with the platform name on every
 * platform, and Expo libraries read it. On Roku that name is `Platform.OS`, "roku". esbuild
 * gets it as a define (build/environment.mjs); Metro's transformer calls `inlineExpoOs`
 * (build/metroTransformer.cjs). Source that never writes it is returned as it is.
 */
export const expoOs = "roku";

// Not inside a longer name or property chain, a quote or a template, or the target of an assignment.
const expoOsReference = /(?<![\w$.'"`])process\.env\.EXPO_OS\b(?!\s*=[^=])/g;

export function inlineExpoOs(source) {
  return source.includes("EXPO_OS")
    ? source.replace(expoOsReference, JSON.stringify(expoOs))
    : source;
}
