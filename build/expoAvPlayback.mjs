/** Expo AV emits declarations for the methods installed by PlaybackMixin as empty class
 * fields. On ES class instances those fields hide the real functions on the prototype. */
export const expoAvPlaybackFile = /[/\\]expo-av[/\\]build[/\\](?:Audio[/\\]Sound|Video)\.js$/;
const declaredMethods =
  /(\/\/ Methods of the Playback interface that are set via PlaybackMixin[^\r\n]*\r?\n)((?:[\t ]+[A-Za-z_$][\w$]*;[\t ]*\r?\n)+)/;
const mixinMethod =
  /^[\t ]*(?:playAsync|playFromPositionAsync|pauseAsync|stopAsync|setPositionAsync|setRateAsync|setVolumeAsync|setIsMutedAsync|setIsLoopingAsync|setProgressUpdateIntervalAsync);[\t ]*(?=\r?$)/gm;

export function prepareExpoAvPlayback(source, file) {
  const name = /[/\\]Sound\.js$/.test(file) ? "Sound" : "Video";
  if (!source.includes(`Object.assign(${name}.prototype, PlaybackMixin)`)) return source;
  // Keep line numbers, initialized fields and unrelated declarations intact.
  return source.replace(
    declaredMethods,
    (_, comment, fields) => comment + fields.replace(mixinMethod, ""),
  );
}
