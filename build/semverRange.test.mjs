import test from "node:test";
import assert from "node:assert/strict";
import { satisfiesRange } from "./semverRange.mjs";

test("ranges follow semver, with prereleases of a matching version included", () => {
  const cases = [
    ["2.2.0", "^2.1.0", true],
    ["2.0.9", "^2.1.0", false],
    ["3.0.0", "^2.1.0", false],
    ["3.0.0-rc.1", "^2.1.0", false],
    ["2.2.0-rc.1", "^2.1.0", true],
    ["2.1.0-rc.1", "^2.1.0", false],
    ["0.2.5", "^0.2.3", true],
    ["0.3.0", "^0.2.3", false],
    ["0.0.4", "^0.0.3", false],
    ["1.2.9", "~1.2.3", true],
    ["1.3.0", "~1.2.3", false],
    ["1.9.0", "1.x", true],
    ["2.0.0", "1.x", false],
    ["1.2.3-beta.2", ">=1.2", true],
    ["9.9.9", "*", true],
    ["9.9.9", "", true],
    ["1.5.0", ">=1.2.3 <2.0.0", true],
    ["2.0.0", ">=1.2.3 <2.0.0", false],
    ["6.20.0", "^6.0.0 || ^7.0.0", true],
    ["7.1.0", "^6.0.0 || ^7.0.0", true],
    ["8.0.0", "^6.0.0 || ^7.0.0", false],
    ["2.3.4-rc.1", "1.2.3 - 2.3.4", true],
    ["2.3.5", "1.2.3 - 2.3.4", false],
    ["1.2.4", "> 1.2.3", true],
    ["1.2.3", "> 1.2.3", false],
    ["1.2.3", "1.2.3", true],
    ["1.2.4", "=1.2.3", false],
  ];
  for (const [version, range, expected] of cases)
    assert.equal(satisfiesRange(version, range), expected, `${version} against ${range}`);
});

test("a version or range that cannot be read gives no answer", () => {
  for (const range of ["latest", "workspace:*", "npm:other@1", "^^1", "not a range", "1.2.3.4"])
    assert.equal(satisfiesRange("1.2.3", range), undefined, range);
  for (const version of ["latest", "1.2", "", undefined, 4])
    assert.equal(satisfiesRange(version, "^1.0.0"), undefined, String(version));
  assert.equal(satisfiesRange("1.2.3", undefined), undefined);
});

test("an earlier admissible version in any nonempty alternative lowers the floor", async () => {
  const { rangeAllowsEarlier } = await import("./semverRange.mjs");
  const check = (range) => rangeAllowsEarlier(range, "0.88.4-rc.1");
  for (const range of ["*", "^0.88.0", ">0.88.4-rc.0", "<0.88.3 || 0.88.4"])
    assert.equal(check(range), true, range);
  for (const range of ["~0.88.4", ">=0.88.4-rc.1 <0.89.0-0", ">0.88.4", ">1.0.0 <0.88.0 || 0.88.4"])
    assert.equal(check(range), false, range);
  assert.equal(check("unknown"), undefined);
});
