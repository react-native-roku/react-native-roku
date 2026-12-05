export const payloadResolutions = Object.freeze({
  "720p": { width: 1280, height: 720 },
  "1080p": { width: 1920, height: 1080 },
});

export function createPayloadMeter() {
  let current;
  const steps = {};
  return {
    steps,
    async step(label, work) {
      current = { focusTableBytes: 0, nativeStringBytes: 0, nativeStructuredBytes: 0 };
      try {
        await work();
        steps[label] = current;
      } finally {
        current = undefined;
      }
    },
    scene(scene) {
      const refs = new WeakSet([scene.root]);
      const create = scene.create.bind(scene);
      scene.create = (type) => {
        const ref = create(type);
        refs.add(ref);
        return ref;
      };
      const set = (ref, field, value) => {
        scene.set(ref, field, value);
        if (!current) return;
        if (typeof value === "string") current.nativeStringBytes += Buffer.byteLength(value);
        else if (value !== null && typeof value === "object" && !refs.has(value)) {
          const json = JSON.stringify(value, (_key, item) => (refs.has(item) ? null : item));
          if (json !== undefined) current.nativeStructuredBytes += Buffer.byteLength(json);
        }
      };
      const publishFocusTable = (table) => {
        scene.publishFocusTable(table);
        if (current) current.focusTableBytes += Buffer.byteLength(table);
      };
      // The router model retains the underlying scene. Its local prepared
      // writes are already represented in the focus table sent to native.
      return new Proxy(scene, {
        get(target, key) {
          if (key === "set") return set;
          if (key === "publishFocusTable") return publishFocusTable;
          const value = Reflect.get(target, key, target);
          return typeof value === "function" ? value.bind(target) : value;
        },
      });
    },
  };
}
