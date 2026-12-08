import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const [run] = process.argv.slice(2);
assert.ok(run, "Usage: node heap-reachability.mjs HEAP_SNAPSHOT_RUN");
const receipt = (file) => JSON.parse(readFileSync(join(run, file), "utf8"));
const bytes = readFileSync(join(run, "catalog.heapsnapshot"));
const hash = createHash("sha256").update(bytes).digest("hex");
const { nodes, edges, strings, snapshot } = JSON.parse(bytes);
const { meta, node_count: nodeCount, edge_count: edgeCount } = snapshot;
const capture = receipt("heap-finished.json");
assert.equal(capture.bytes, bytes.length);
assert.equal(capture.nodeCount, nodeCount);
assert.equal(capture.edgeCount, edgeCount);

const nodeStride = meta.node_fields.length;
const edgeStride = meta.edge_fields.length;
const nodeField = Object.fromEntries(meta.node_fields.map((name, index) => [name, index]));
const edgeField = Object.fromEntries(meta.edge_fields.map((name, index) => [name, index]));
const nodeTypes = meta.node_types[nodeField.type];
const edgeTypes = meta.edge_types[edgeField.type];
assert.equal(nodes.length, nodeCount * nodeStride);
assert.equal(edges.length, edgeCount * edgeStride);
const edgeOffsets = new Uint32Array(nodeCount + 1);
for (let node = 0; node < nodeCount; node++)
  edgeOffsets[node + 1] =
    edgeOffsets[node] + nodes[node * nodeStride + nodeField.edge_count] * edgeStride;
assert.equal(edgeOffsets[nodeCount], edges.length);

const nameOf = (node) => strings[nodes[node * nodeStride + nodeField.name]];
const typeOf = (node) => nodeTypes[nodes[node * nodeStride + nodeField.type]];
const edgeType = (edge) => edgeTypes[edges[edge + edgeField.type]];
const targetOf = (edge) => edges[edge + edgeField.to_node] / nodeStride;
function findEdge(node, type, name) {
  for (let edge = edgeOffsets[node]; edge < edgeOffsets[node + 1]; edge += edgeStride)
    if (edgeType(edge) === type && strings[edges[edge + edgeField.name_or_index]] === name)
      return targetOf(edge);
}

assert.equal(typeOf(0), "synthetic");
assert.ok(
  Array.from({ length: edgeOffsets[1] / edgeStride }, (_, index) =>
    nameOf(targetOf(index * edgeStride)),
  ).includes("(GC roots)"),
);
const strong = new Uint8Array(nodeCount);
const queue = new Uint32Array(nodeCount);
strong[0] = 1;
let length = 1;
for (let index = 0; index < length; index++) {
  const node = queue[index];
  for (let edge = edgeOffsets[node]; edge < edgeOffsets[node + 1]; edge += edgeStride) {
    const type = edgeType(edge);
    if (type === "weak" || type === "shortcut") continue;
    const target = targetOf(edge);
    if (strong[target]) continue;
    strong[target] = 1;
    queue[length++] = target;
  }
}

const weakReferences = new Set();
const domNodes = new Map();
const nativeMaps = [];
for (let node = 0; node < nodeCount; node++) {
  const name = nameOf(node);
  if (typeOf(node) === "synthetic" && name === "(WeakRefs)") {
    for (let edge = edgeOffsets[node]; edge < edgeOffsets[node + 1]; edge += edgeStride)
      if (edgeType(edge) === "weak") weakReferences.add(targetOf(edge));
  }
  if (name.startsWith("SdkSceneGraph")) {
    const map = findEdge(node, "property", "nativeNodes");
    if (map !== undefined && strong[node]) nativeMaps.push(map);
  }
  if (!name.startsWith("JSObject(r, ")) continue;
  const reference = findEdge(node, "property", "r");
  if (reference === undefined || nameOf(reference) !== "HostObject") continue;
  const prototype = findEdge(node, "internal", "parent");
  const tag = prototype === undefined ? undefined : findEdge(prototype, "property", "t");
  domNodes.set(node, { reference, tag: tag === undefined ? "unknown" : nameOf(tag) });
}
const [nativeMap] = nativeMaps;
assert.equal(nativeMaps.length, 1, "Expected one live SDK adapter map for the catalog");
const storage = findEdge(nativeMap, "internal", "storage");
assert.equal(nameOf(storage), "OrderedHashMap");
const mapValues = new Set();
for (
  let entry = findEdge(storage, "internal", "firstIterationEntry");
  entry !== undefined;
  entry = findEdge(entry, "internal", "nextIterationEntry")
) {
  const value = findEdge(entry, "internal", "value");
  assert.ok(domNodes.has(value) && strong[value], "Invalid SDK adapter map value");
  assert.ok(!mapValues.has(value), "Repeated SDK adapter map value");
  mapValues.add(value);
}
const weakOnlyByTag = new Map();
let strongWrappers = 0;
let nonStrongWithoutWeakRoot = 0;
for (const [node, { reference, tag }] of domNodes) {
  if (strong[node]) {
    assert.ok(strong[reference]);
    strongWrappers++;
  } else if (!strong[reference] && weakReferences.has(reference)) {
    weakOnlyByTag.set(tag, (weakOnlyByTag.get(tag) ?? 0) + 1);
  } else nonStrongWithoutWeakRoot++;
}
console.log(
  JSON.stringify(
    {
      zipSha256: receipt("identity.json").sha256,
      heapSha256: hash,
      nodeCount,
      edgeCount,
      sdkAdapterMapEntries: mapValues.size,
      sdkDomNodes: domNodes.size,
      strongWrappers,
      weakOnlyByTag: Object.fromEntries(weakOnlyByTag),
      nonStrongWithoutWeakRoot,
    },
    null,
    2,
  ),
);
