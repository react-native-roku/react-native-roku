// Source for the three deliberately small apps. Never load the package in the scanner.
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import assert from "node:assert/strict";

export const operations = {
  zustand: {
    imports: 'import { createStore } from "zustand/vanilla";',
    setup: "probe.store = createStore(() => ({ value: 0 }));",
  },
  "@react-native-async-storage/async-storage": {
    imports: 'import storage from "@react-native-async-storage/async-storage";',
    setup: "probe.storage = storage;",
  },
  "react-native-video": {
    imports: 'import Video from "react-native-video";',
    setup: "probe.ref = React.createRef(); probe.ends = 0; probe.errors = [];",
    jsx: `<Video ref={probe.ref} source={{uri:"https://fixture.invalid/first.mp4",type:"video/mp4"}}
      style={{width:320,height:180}} paused onError={event => probe.errors.push(event.error.errorCode)} onEnd={() => probe.ends++} />`,
  },
};

export function operationSource(name) {
  const spec = operations[name];
  return `import * as React from "react";
import { Text, View } from "react-native";
${spec.imports}
const probe = globalThis.__rokuLibraryProbe;
probe.stage = "mount";
${spec.setup}
export default function App() {
  return <View><Text>Ready</Text>${spec.jsx ?? ""}</View>;
}`;
}

// A reviewed pair is explicit input. A receipt verifies consistency, not authorship.
export function readPair(directory) {
  const receipt = JSON.parse(readFileSync(resolve(directory, "verified.json")));
  assert.match(receipt.version, /^0\.0\.0-local\.h[a-f0-9]{20}$/);
  const archive = resolve(directory, "renderer.tgz");
  const companion = resolve(directory, "adapters.tgz");
  const digest = (path) =>
    "sha512-" + createHash("sha512").update(readFileSync(path)).digest("base64");
  assert.equal(digest(archive), receipt.rendererIntegrity, "Renderer integrity mismatch");
  assert.equal(digest(companion), receipt.companionIntegrity, "Companion integrity mismatch");
  const read = (path, file = "package.json") =>
    JSON.parse(execFileSync("tar", ["-xOzf", path, "package/" + file]));
  const renderer = read(archive);
  const provenance = read(archive, "provenance.json");
  assert.equal(renderer.name, "react-native-roku");
  assert.equal(provenance.schema, "react-native-roku-provenance/v1");
  assert.equal(provenance.name, renderer.name);
  assert.equal(provenance.version, renderer.version);
  assert.equal(provenance.clean, true, "Expected a clean renderer build");
  assert.match(provenance.commit, /^[a-f0-9]{40}$/);
  assert.equal(provenance.commit, receipt.commit, "Renderer commit mismatch");
  for (const host of ["rn", "tv", "video-only rn"]) {
    assert.ok(
      Array.isArray(receipt.hosts) && receipt.hosts.includes(host),
      "Missing check for " + host,
    );
  }
  const pkg = read(companion);
  assert.equal(pkg.private, true);
  assert.equal(pkg.name, "@react-native-roku/adapters");
  assert.equal(pkg.name, receipt.name);
  assert.equal(pkg.version, receipt.version);
  assert.equal(pkg.peerDependencies["react-native-roku"], renderer.version);
  const trustedLibraries = [pkg.name + "@" + pkg.version];
  assert.deepEqual(receipt.trustedLibraries, trustedLibraries);
  const pins = {};
  for (const name of Object.keys(operations)) {
    if (name === "zustand") continue;
    assert.match(pkg.peerDependencies[name], /^\d+\.\d+\.\d+$/);
    pins[name] = pkg.peerDependencies[name];
  }
  return { receipt, archive, companion, trustedLibraries, pins };
}

// Known negative controls are useful evidence only when they reach the expected boundary.
// A newly portable control is worth reporting, but doesn't block the intended configuration.
export function issuesFor(row, pair) {
  const issues = [];
  const expected = pair && pair.pins[row.name] ? pair.receipt.name : null;
  function check(item, control) {
    const prefix = control ? "control" : "app";
    const add = (reason) => issues.push(prefix + " " + reason);
    if (!item?.operation) return add("missing operation result");
    if (!item.bundle || !item.selectedFiles?.length) add("missing bundle inputs");
    if (!item.audit || item.audit.violations.length) add("import audit failed");
    if (pair && item.provider !== (control ? null : expected)) add("unexpected provider");
    if (item.render?.status !== "ok") add("first draw failed");
    if (item.operation.cleanup !== "passed") add("disposal unverified");
    if (item.operation.status === "passed") return;
    const { stage, message } = item.operation;
    if (control && item.operation.status === "failed") {
      if (
        item.name === "react-native-video" &&
        stage === "native view" &&
        message?.includes("Missing RCTVideo surface")
      )
        return;
      if (
        item.name === "@react-native-async-storage/async-storage" &&
        stage === "write" &&
        /window is not defined/.test(message)
      )
        return;
    }
    add("failed at " + stage);
  }
  check(row, false);
  if (pair) {
    check(row.control, true);
    if (row.control?.name !== row.name) issues.push("unmatched libraries");
    if (
      !row.version ||
      row.version !== row.control?.version ||
      (pair.pins[row.name] && row.version !== pair.pins[row.name])
    )
      issues.push("unmatched versions");
  }
  return issues;
}
