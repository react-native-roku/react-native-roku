/**
 * `react-native/Libraries/Core/Devtools/symbolicateStackTrace`: Roku has no
 * symbolication server, so the frames come back as they were given.
 */
export default async function symbolicateStackTrace(stack: readonly unknown[] = []) {
  return { stack, codeFrame: null };
}
