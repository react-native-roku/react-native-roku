import { parseActiveApp, parseMediaPlayer } from "../../build/device.mjs";

/** Keep only the facts needed for a journey. Media URLs and titles stay out of reports. */
export async function readPlayback(client) {
  const [active, media, tree] = await Promise.all([
    client.query("active-app"),
    client.query("media-player"),
    client.query("app-ui"),
  ]);
  return {
    app: parseActiveApp(active).id,
    ...parseMediaPlayer(media),
    hdcp: /HDCP.{0,100}(?:error|unauthorized|020)|(?:error[\s_-]*code[\s:=">]*|roku-error[-:])020\b/i.test(
      tree + "\n" + media,
    ),
  };
}

const fatal = (sample) => {
  if (sample.hdcp) return "Roku reported an HDCP error";
  if (sample.app !== "dev") return "the development channel is no longer active";
  if (sample.error && sample.error !== "false") return "the media player reported an error";
  return null;
};

/** Observe new playback, including at least one second of position advance in the play state. */
export async function waitForPlayback(mode, driver, timeoutMs) {
  const at = driver.now();
  const result = { mode, samples: 0, first: null, last: null };
  if (!driver.playback) return { ...result, failure: "this driver cannot query ECP playback" };
  let playingAt = null;
  for (;;) {
    try {
      const sample = await driver.playback();
      result.last = sample;
      result.samples++;
      const failure = fatal(sample);
      if (failure) return { ...result, failure };
      if (mode === "closed" && ["close", "none"].includes(sample.state)) return result;
      if (
        mode === "advancing" &&
        sample.state === "play" &&
        sample.error === "false" &&
        Number.isFinite(sample.positionSeconds)
      ) {
        if (!result.first || sample.positionSeconds < result.first.positionSeconds) {
          result.first = sample;
          playingAt = driver.now();
        }
        if (
          driver.now() - playingAt >= 1000 &&
          sample.positionSeconds - result.first.positionSeconds >= 1
        )
          return result;
      } else {
        result.first = null;
      }
    } catch (error) {
      result.readError = String(error?.message ?? error);
      result.first = null;
    }
    if (driver.now() - at >= timeoutMs)
      return { ...result, failure: `ECP did not confirm playback ${mode} within ${timeoutMs} ms` };
    await driver.sleep(Math.min(250, timeoutMs - (driver.now() - at)));
  }
}
