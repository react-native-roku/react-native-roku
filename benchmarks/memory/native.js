// Only the firmware API is simulated. The archive provides SDK bootstrap,
// transactions, Solid nodes, JS observers, RNR host adapters and the app.
class P7NativeNode {
  constructor(type, id) {
    this.type = type;
    this.id = id;
    this.fields = Object.create(null);
    this.children = [];
    this.parent = null;
    this.observed = new Set();
    this.fontReadyAt = Infinity;
  }
}

function p7CreateNative(height, modelType, application = "TvReference") {
  const counts = {
    created: 0,
    attached: 0,
    removed: 0,
    transactions: 0,
    fields: 0,
    nodesObserved: 0,
    fieldsUnobserved: 0,
    notifications: 0,
    focusTables: 0,
    fontMeasures: 0,
    facts: 0,
    rasters: 0,
    files: 0,
  };
  const resolution = { width: (height * 16) / 9, height };
  const files = new Map();
  const interned = new Map();
  const apiInvocations = {};
  let declared;
  let sdk;
  let routerNode;
  let keyHandler;
  let sequence = 0;
  let requestedExit = false;
  let pendingNativeOperations = [];
  const newNode = (type) => new P7NativeNode(type, ++counts.created);
  const anchor = newNode(application + "Anchor");

  function* attached(node = anchor) {
    yield node;
    for (const child of node.children) yield* attached(child);
  }
  const nativeTree = {
    nodes: { values: () => attached() },
    set: (node, field, value) => {
      node.fields[field] = value;
    },
    emit: (node, field, value) => emit(node, field, value),
  };
  const router = new p7Focus.FocusRouterModel(nativeTree, (event) =>
    emit(routerNode ?? keyHandler, "keyEvent", event),
  );
  // The native router keeps the current prepared table, not a test trace.
  router.tables.push = router.keyEvents.push = () => 0;

  function intern(text) {
    let ref = interned.get(text);
    if (!ref) {
      ref = { text };
      interned.set(text, ref);
    }
    return ref;
  }
  function emit(node, field, value) {
    if (!node || !node.observed.has(field)) return;
    counts.notifications++;
    const ref = intern(field);
    const sink = sdk.treeManipulation;
    if (typeof value === "string") {
      sink.onNodeStringFieldChange(anchor, node, ref, value);
    } else if (typeof value === "boolean") {
      sink.onNodeBoolFieldChange(anchor, node, ref, value);
    } else if (typeof value === "number") {
      sink.onNodeIntFieldChange(anchor, node, ref, value);
    } else {
      const request = sdk.structuredData.createObject();
      for (const [name, entry] of Object.entries(value)) {
        if (entry === null) sdk.structuredData.insertNull(request, name);
        else if (typeof entry === "boolean") sdk.structuredData.insertBool(request, name, entry);
        else if (typeof entry === "number") sdk.structuredData.insertFloat(request, name, entry);
        else sdk.structuredData.insertString(request, name, String(entry));
      }
      sink.onNodeObjectFieldChange(anchor, node, ref, request);
    }
  }
  function scheduleReply(node, data, delay = 5) {
    setTimeout(() => emit(node, "reply", JSON.stringify(data)), delay);
  }
  function rasterRequest(node, request) {
    const { id, type, width, height, name } = request;
    if (type === "dispose") {
      files.clear();
      return;
    }
    const answer = { id, version: request.version };
    counts.rasters++;
    if (type === "mask") {
      answer.format = "alpha8";
      answer.pixels = btoa("\xff".repeat(width * height));
    } else if (type === "draw" || type === "write") {
      answer.uri = "tmp:/react-native-roku-text-" + node.fields.namespace + "/" + name;
      files.set(answer.uri, type === "draw" ? width * height * 4 : (request.data.length * 3) / 4);
    } else if (type === "delete") {
      files.delete(request.uri);
    } else {
      throw Error("Unknown raster request " + type);
    }
    scheduleReply(node, answer, 55);
  }
  function fileRequest(node, request) {
    counts.files++;
    const { op, uri } = request;
    let value;
    if (op === "list" || op === "readDirectory") {
      value = [...new Set([...files.keys()].map((path) => path.slice(5).split("/")[0]))];
      if (uri !== "tmp:/")
        value = [...files.keys()]
          .filter((path) => path.startsWith(uri + "/"))
          .map((path) => path.slice(uri.length + 1));
    } else if (op === "stat" || op === "info") {
      value = { exists: true, size: files.get(uri) ?? 0, isDirectory: !files.has(uri) };
    } else if (op === "delete") {
      value = files.delete(uri);
    } else {
      scheduleReply(node, { ok: false, error: "Host fixture has no file payload for " + op });
      return;
    }
    scheduleReply(node, { ok: true, value });
  }
  function setNative(node, field, value) {
    counts.fields++;
    node.fields[field] = value;
    if (field === "size" && node.type.toLowerCase() === "font") node.fontReadyAt = Date.now() + 35;
    if (field === "focusTable" && node === routerNode) {
      counts.focusTables++;
      router.receive(value);
    }
    if (field === "focusSampleTicket" && node.type === "RNRAppControl") {
      const { focusSampleTarget, focusSamplePrevious } = node.fields;
      node.fields.focusSampleTarget = node.fields.focusSamplePrevious = null;
      const physical = router.physical;
      const index =
        physical && focusSampleTarget === physical
          ? 0
          : physical && focusSamplePrevious === physical
            ? 1
            : -1;
      setTimeout(() => emit(node, "focusSampleReply", value + ":" + index), 1);
    }
    if (field === "exitRequested" && value === true) requestedExit = true;
    if ((field === "uri" || field === "bitmapUri") && typeof value === "string" && value.length) {
      setTimeout(() => {
        if (node.fields[field] === value) emit(node, "loadStatus", "ready");
      }, 16);
    }
    if (field !== "request" || typeof value !== "string" || !value) return;
    if (node.type === "RNRDeviceFacts") {
      counts.facts++;
      const { id } = JSON.parse(value);
      scheduleReply(node, {
        id,
        facts: {
          timeZone: "America/New_York",
          clientId: "p7",
          uiResolution: resolution,
          designResolution: resolution,
        },
      });
    } else if (node.type === "RNRTextRaster") {
      rasterRequest(node, JSON.parse(value));
    } else if (node.type === "RNRFileTask") {
      fileRequest(node, JSON.parse(value));
    }
  }
  function move(parent, child, before) {
    if (child.parent) {
      const previous = child.parent.children;
      const index = previous.indexOf(child);
      if (index >= 0) previous.splice(index, 1);
    }
    const index = before ? parent.children.indexOf(before) : -1;
    if (index >= 0) parent.children.splice(index, 0, child);
    else parent.children.push(child);
    child.parent = parent;
    counts.attached++;
  }
  function remove(parent, child) {
    const index = parent.children.indexOf(child);
    if (index < 0) return;
    parent.children.splice(index, 1);
    child.parent = null;
    counts.removed++;
    for (const node of attached(child)) {
      if (node === router.physical) router.focusLost();
      node.observed.clear();
    }
  }
  const enqueue = (action) => pendingNativeOperations.push(action);
  const set = (_anchor, node, property, value) =>
    enqueue(() => setNative(node, property.text, value));
  const tree = {
    createNode(_anchor, type) {
      const node = newNode(type.text);
      if (node.type === "RNRFocusRouter") routerNode = node;
      if (node.type === "key-handler") keyHandler = node;
      return node;
    },
    appendNode: (_anchor, parent, child) => enqueue(() => move(parent, child)),
    insertNodeBefore: (_anchor, parent, child, before) =>
      enqueue(() => move(parent, child, before)),
    removeNode: (_anchor, parent, child) => enqueue(() => remove(parent, child)),
    setNodePropNull: (a, n, p) => set(a, n, p, null),
    setNodePropBool: set,
    setNodePropInt: set,
    setNodePropFloat: set,
    setNodePropString: set,
    setNodePropObject: set,
    setNodePropArray: set,
    setNodePropNodeRef: set,
    removeNodeProp: (_anchor, node, property) =>
      enqueue(() => {
        delete node.fields[property.text];
      }),
    setFocus: (_anchor, node, picked) =>
      enqueue(() => {
        if (!picked) {
          if (router.physical === node) router.focusLost();
        } else if (node === anchor || node === routerNode) {
          router.focusLost();
        } else {
          router.setFocus(node);
        }
      }),
    registerFieldChangeHandler(_anchor, node, field) {
      counts.nodesObserved++;
      node.observed.add(field.text);
    },
    unregisterFieldHandler(_anchor, node, field) {
      counts.fieldsUnobserved++;
      node.observed.delete(field.text);
    },
  };

  const append = (array, value) => array.push(value);
  const insert = (object, key, value) => {
    object[typeof key === "string" ? key : key.text] = value;
  };
  const structured = {
    createObject: () => ({}),
    createArray: () => [],
    insertBool: insert,
    insertFloat: insert,
    insertInt: insert,
    insertString: insert,
    insertObject: insert,
    insertArray: insert,
    insertNodeRef: insert,
    insertNull: (object, key) => insert(object, key, null),
    appendBool: append,
    appendFloat: append,
    appendInt: append,
    appendString: append,
    appendObject: append,
    appendArray: append,
    appendNodeRef: append,
    appendNull: (array) => append(array, null),
  };

  const noop = () => {};
  const size = (font) => Number(font.fields.size) || 20;
  const storage = new Map();
  const singletons = {
    LoggerAPI: {
      getLoggerRef: (name) => name,
      logDevConsole: (_name, _level, message) => print("P7 SDK", message),
    },
    DeviceInfo: {
      apiVersion: 1,
      model: modelType,
      currentLocale: "en_US",
      timezone: "America/New_York",
      osVersion: { major: 16, minor: 0, build: "853" },
      graphicsPlatform: "opengl",
      getRandomUUID: () => "00000000-0000-4000-8000-" + String(++sequence).padStart(12, "0"),
    },
    AppInfo: { getManifestValue: () => "", getID: () => "dev", getTitle: () => application },
    AppMemoryMonitor: {
      getTSHeapInfo: () => HermesInternal.getInstrumentedStats(),
      getChannelAvailableMemory: () => 0,
      getMemoryLimitPercent: () => 0,
      getChannelMemoryLimit: () => ({}),
    },
    LaunchConfig: {
      setLaunchParamsUpdateHandler: (setter) => {
        if (setter) setter({});
      },
    },
    Input: { setInputHandler: noop, setVoiceInputHandler: noop },
    LifecycleAPI: {
      setSuspendHandler: noop,
      setResumeHandler: noop,
      completeSuspend: noop,
      completeResume: noop,
    },
    SignalBeacon: { signal: noop },
    AudioGuide: { say: noop },
    Registry: {
      read: (section, key) => storage.get(section + "/" + key) ?? null,
      write: (section, key, value) => storage.set(section + "/" + key, value),
      flush: noop,
    },
    FontMeasureApi: {
      getOneLineHeight(font) {
        counts.fontMeasures++;
        return Date.now() >= font.fontReadyAt ? size(font) * 1.2 : 0;
      },
      getOneLineWidth(font, text, maxWidth) {
        counts.fontMeasures++;
        return Math.min(Array.from(text).length * size(font) * 0.52, maxWidth || Infinity);
      },
      getAscent: (font) => size(font) * 0.9,
      getDescent: (font) => size(font) * 0.3,
    },
  };
  const getSingleton = (name) => {
    apiInvocations[name] = (apiInvocations[name] || 0) + 1;
    if (name in singletons) return singletons[name];
    return null;
  };
  globalThis.roku = {
    Setup: {
      initApiObject: (bindings) => {
        sdk = bindings;
      },
    },
    ComponentDeclarationApi: {
      declareComponent: (component) => {
        declared = component;
      },
      commit: noop,
    },
    InternStringApi: { internString: intern },
    TreeManipulationApi: tree,
    AnchorManipulationEventApi: {},
    Transaction: {
      start: noop,
      end() {
        counts.transactions++;
        const operations = pendingNativeOperations;
        pendingNativeOperations = [];
        for (const run of operations) run();
      },
    },
    StructuredDataApi: structured,
    LogLevel: { TRACE: 0, DEBUG: 1, INFO: 2, WARN: 3, ERROR: 4 },
    getRuntimeSingletonSync: getSingleton,
    getRuntimeSingleton: (name) => Promise.resolve(getSingleton(name)),
    crypto: { getRandomBytes: (length) => new ArrayBuffer(length) },
    hasFeature: () => false,
  };

  return {
    start() {
      if (!sdk || declared?.text !== anchor.type)
        throw Error("Archive did not register its SDK anchor");
      sdk.anchorNode.createAnchorNode(declared, anchor);
      router.focusLost();
    },
    stop() {
      sdk.anchorNode.removeAnchorNode(anchor);
      router.focusLost();
      router.flush();
    },
    destroyAnchor() {
      for (const child of [...anchor.children]) remove(anchor, child);
      routerNode = undefined;
      keyHandler = undefined;
    },
    key(key, pressed) {
      const remote = key === "Select" ? "OK" : key.toLowerCase();
      const from = router.physical?.fields.id;
      const event = router.press(remote, pressed);
      if (typeof p7Debug !== "undefined" && p7Debug)
        print(
          "P7_KEY",
          key,
          pressed,
          from,
          JSON.stringify(event),
          "ack",
          router.acknowledged,
          "forwarded",
          router.forwarded,
          "session",
          router.session,
        );
      router.flush();
    },
    flush: () => router.flush(),
    focus: () => router.physical?.fields.id ?? null,
    inventory: () => ({
      ...counts,
      activeNativeNodes: Array.from(attached()).length,
      stringRefs: interned.size,
      temporaryFiles: files.size,
      apiInvocations,
      requestedExit,
    }),
  };
}
