const picker = "profile:0";
const home = "card:0:0";
const rail = ["home", "search", "library", "settings", "profile"].map((name) => "nav:" + name);
function timed(journey) {
  return {
    start: journey.start,
    description: journey.description,
    steps: journey.steps.map((step) => (step.key ? { ...step, timeoutMs: 45_000 } : step)),
  };
}

/** Run a full navigation cycle using the same focus guard as the regular lab. */
async function referenceCycle({ run, checkpoint, journeys }) {
  await run("pick-profile", timed(journeys["pick-profile"]));
  await run("open-back", timed(journeys["open-back"]));
  await checkpoint("home-after-back", home);
  await run("row-move", timed(journeys["row-move"]));
  let focused = await run("enter-rail", {
    start: home,
    steps: [{ key: "Left", expect: rail, timeoutMs: 45_000 }],
  });
  const origin = rail.indexOf(focused);
  if (origin < 0) throw Error(`Expected a navigation rail control, got ${focused}`);
  for (const target of rail.slice(origin + 1)) {
    focused = await run("down-rail", {
      start: focused,
      steps: [{ key: "Down", expect: target, timeoutMs: 45_000 }],
    });
  }
  await run("return-to-picker", {
    start: "nav:profile",
    steps: [{ key: "Select", expect: picker, timeoutMs: 45_000 }],
  });
  await checkpoint("picker-return", picker);
}
