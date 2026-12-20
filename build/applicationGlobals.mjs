/** The preview keeps its browser APIs outside the application bundle. */
export function createApplicationGlobals(host, absent) {
  const hidden = new Set(absent);
  const installed = Object.create(null);
  const isVisible = (key) => !hidden.has(key);
  const application = new Proxy(installed, {
    get(target, key) {
      if (key === "globalThis") return application;
      if (Object.hasOwn(target, key)) return Reflect.get(target, key, application);
      if (isVisible(key)) return Reflect.get(host, key, host);
    },
    has(target, key) {
      return Object.hasOwn(target, key) || (isVisible(key) && Reflect.has(host, key));
    },
    set(target, key, value, receiver) {
      if (!isVisible(key) || Object.hasOwn(target, key))
        return Reflect.set(target, key, value, receiver);
      return Reflect.set(host, key, value, host);
    },
    deleteProperty(target, key) {
      if (!isVisible(key) || Object.hasOwn(target, key)) return Reflect.deleteProperty(target, key);
      return Reflect.deleteProperty(host, key);
    },
    getOwnPropertyDescriptor(target, key) {
      const own = Reflect.getOwnPropertyDescriptor(target, key);
      if (own || !isVisible(key)) return own;
      const value = Reflect.getOwnPropertyDescriptor(host, key);
      if (value) return { ...value, configurable: true };
    },
    ownKeys(target) {
      return [...new Set([...Reflect.ownKeys(host).filter(isVisible), ...Reflect.ownKeys(target)])];
    },
  });
  return application;
}

/** Expose a host API only when it is present on both qualified firmware versions. */
export function absentApplicationGlobals(profile, host) {
  return Object.entries(profile.hosts[host].globals)
    .filter(
      ([name, type]) =>
        type !== "undefined" &&
        profile.devices.some(
          ({ globals }) => globals[name] === "undefined" || globals[name] === "throws",
        ),
    )
    .map(([name]) => name);
}

/** The host renderer runs in a process created solely for the application. */
export function hideApplicationGlobals(target, absent) {
  for (const key of absent) {
    if (Reflect.deleteProperty(target, key) && !(key in target)) continue;
    if (Reflect.set(target, key, undefined) && target[key] === undefined) continue;
    throw Error(`Cannot hide non-Roku global ${key} in the host renderer`);
  }
}

/** esbuild substitutes only unbound identifiers, leaving application declarations alone. */
export function applicationGlobalDefines(names, binding) {
  return Object.fromEntries([
    ...names
      .filter(
        (name) =>
          /^[A-Za-z_$][\w$]*$/.test(name) &&
          !["globalThis", "undefined", "NaN", "Infinity", "eval"].includes(name),
      )
      .map((name) => [name, `${binding}.${name}`]),
    ["globalThis", binding],
  ]);
}
