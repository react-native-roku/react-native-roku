// The archive calls this at its actual DirectScene.detach retirement insertion.
// Only weak references survive to the next checkpoint.
const p8Seen = new WeakSet();
let p8WeakRefs = [];
let p8Registered = 0;

function p8TrackRetired(element) {
  if (p8Seen.has(element)) return;
  p8Seen.add(element);
  p8WeakRefs.push(new WeakRef(element));
  p8Registered++;
}

function p8RetirementSnapshot() {
  const survivors = [];
  let liveRetired = 0;
  let liveReattached = 0;
  for (const reference of p8WeakRefs) {
    const element = reference.deref();
    if (!element) continue;
    survivors.push(reference);
    if (element.attached === false && element.ref === null) liveRetired++;
    else liveReattached++;
  }
  p8WeakRefs = survivors;
  return { registered: p8Registered, liveRetired, liveReattached };
}
