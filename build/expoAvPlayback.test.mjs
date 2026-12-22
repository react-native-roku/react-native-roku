import assert from "node:assert/strict";
import { test } from "node:test";
import { runInNewContext } from "node:vm";
import { expoAvPlaybackFile, prepareExpoAvPlayback } from "../legacy/expoAvPlayback.mjs";

for (const [name, leaf] of [
  ["Sound", "Audio/Sound.js"],
  ["Video", "Video.js"],
]) {
  test(`${name} exposes Expo's actual playback commands without changing unrelated fields`, () => {
    const path = `/consumer/node_modules/expo-av/build/${leaf}`;
    const source = `const PlaybackMixin = { pauseAsync() { return this.setStatusAsync(false) } };
class ${name} {
  // Methods of the Playback interface that are set via PlaybackMixin
  pauseAsync;
  unknown;
  playAsync = 42;
  setStatusAsync(value) { return value }
}
Object.assign(${name}.prototype, PlaybackMixin);
new ${name}();`;
    assert.ok(expoAvPlaybackFile.test(path));
    assert.equal(runInNewContext(source).pauseAsync, undefined);
    const output = prepareExpoAvPlayback(source, path);
    const instance = runInNewContext(output);
    assert.equal(instance.pauseAsync(), false);
    assert.equal(instance.playAsync, 42);
    assert.ok(Object.hasOwn(instance, "unknown"));
    assert.equal(output.split("\n").length, source.split("\n").length);
    const independent = source.replace(`Object.assign(${name}.prototype, PlaybackMixin)`, "void 0");
    assert.equal(prepareExpoAvPlayback(independent, path), independent);
    assert.equal(expoAvPlaybackFile.test(`/consumer/another/build/${leaf}`), false);
  });
}
