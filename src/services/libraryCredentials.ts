import { RokuHostError } from "../scene/sceneGraph.types";
import { nativeDeviceServices } from "../react-native/environment";

function documents() {
  const credentials = nativeDeviceServices().storage.credentials;
  if (!credentials)
    throw new RokuHostError("C21_SECRET_STORAGE", "The host cannot encrypt library credentials");
  return credentials;
}

function entries(value: string | null): Map<string, string> {
  if (value === null) return new Map();
  try {
    const pairs: unknown = JSON.parse(value);
    if (
      Array.isArray(pairs) &&
      pairs.every(
        (pair) =>
          Array.isArray(pair) &&
          pair.length === 2 &&
          typeof pair[0] === "string" &&
          typeof pair[1] === "string",
      )
    )
      return new Map(pairs);
  } catch {}
  throw new RokuHostError("C21_SECRET_STORAGE", "Invalid encrypted library credential document");
}

function namespace(name: string) {
  return {
    async get(key: string): Promise<string | null> {
      return entries(await documents().read(name)).get(key) ?? null;
    },
    async keys(): Promise<string[]> {
      return [...entries(await documents().read(name)).keys()];
    },
    async set(key: string, value: string | null): Promise<void> {
      if (typeof key !== "string" || (value !== null && typeof value !== "string"))
        throw new TypeError("Encrypted storage needs a string key and value");
      return documents().update(name, (current) => {
        const data = entries(current);
        if (value === null) data.delete(key);
        else data.set(key, value);
        return data.size ? JSON.stringify([...data]) : null;
      });
    },
    async clear(): Promise<void> {
      return documents().update(name, () => null);
    },
  };
}

const encryptedStorage = namespace("react-native-encrypted-storage");
export const encryptedStorageModule = Object.freeze({
  setItem: (key: string, value: string) => encryptedStorage.set(key, value),
  getItem: encryptedStorage.get,
  removeItem: (key: string) => encryptedStorage.set(key, null),
  clear: encryptedStorage.clear,
});

type Options = {
  readonly service?: string;
  readonly server?: string;
  readonly accessible?: string;
  readonly accessGroup?: string;
  readonly accessControl?: string;
  readonly authenticationType?: string;
  readonly cloudSync?: boolean;
  readonly securityLevel?: string;
  readonly storage?: string;
};
const generic = namespace("react-native-keychain-generic");
const internet = namespace("react-native-keychain-internet");
const storage = "RokuDeviceCrypto";
const unsupportedPolicy = () =>
  new RokuHostError(
    "C21_SECRET_POLICY",
    "Roku cannot enforce the requested mobile keychain policy",
  );

function verifyPolicy(options: Options | null | undefined): void {
  if (
    options?.accessControl != null ||
    options?.accessGroup != null ||
    options?.authenticationType != null ||
    options?.cloudSync === true ||
    (options?.accessible != null && options.accessible !== "AccessibleAlways") ||
    (options?.securityLevel != null && options.securityLevel !== "ANY") ||
    options?.storage != null
  )
    throw unsupportedPolicy();
}

function requiredServer(server?: string): string {
  if (!server) throw new TypeError("Internet credentials require a server");
  return server;
}

async function save(
  store: ReturnType<typeof namespace>,
  service: string,
  username: string,
  password: string,
) {
  if (typeof username !== "string" || typeof password !== "string")
    throw new TypeError("The keychain username and password must be strings");
  await store.set(service, JSON.stringify([username, password]));
  return { service, storage };
}

async function read(store: ReturnType<typeof namespace>, service: string) {
  const value = await store.get(service);
  if (value === null) return false;
  try {
    const pair: unknown = JSON.parse(value);
    if (
      Array.isArray(pair) &&
      pair.length === 2 &&
      typeof pair[0] === "string" &&
      typeof pair[1] === "string"
    )
      return { service, username: pair[0], password: pair[1], storage };
  } catch {}
  throw new RokuHostError("C21_SECRET_STORAGE", "Invalid encrypted keychain record");
}

export const keychainModule = Object.freeze({
  async setGenericPasswordForOptions(
    options: Options | null | undefined,
    username: string,
    password: string,
  ) {
    verifyPolicy(options);
    return save(generic, options?.service ?? "", username, password);
  },
  async getGenericPasswordForOptions(options?: Options | null) {
    verifyPolicy(options);
    return read(generic, options?.service ?? "");
  },
  async hasGenericPasswordForOptions(options?: Options | null) {
    verifyPolicy(options);
    return (await read(generic, options?.service ?? "")) !== false;
  },
  async resetGenericPasswordForOptions(options?: Options | null) {
    verifyPolicy(options);
    await generic.set(options?.service ?? "", null);
    return true;
  },
  async getAllGenericPasswordServices(options?: Options | null) {
    verifyPolicy(options);
    return generic.keys();
  },
  async getAllInternetCredentialServers(options?: Options | null) {
    verifyPolicy(options);
    return internet.keys();
  },
  async setInternetCredentialsForServer(
    server: string,
    username: string,
    password: string,
    options?: Options | null,
  ) {
    verifyPolicy(options);
    return save(internet, requiredServer(server), username, password);
  },
  async getInternetCredentialsForServer(server: string, options?: Options | null) {
    verifyPolicy(options);
    const result = await read(internet, requiredServer(server));
    return result && { ...result, server };
  },
  async hasInternetCredentialsForOptions(options: Options) {
    verifyPolicy(options);
    return (await read(internet, requiredServer(options?.server ?? options?.service))) !== false;
  },
  async resetInternetCredentialsForOptions(options: Options) {
    verifyPolicy(options);
    await internet.set(requiredServer(options?.server ?? options?.service), null);
    return true;
  },
  async getSupportedBiometryType() {
    return null;
  },
  async canCheckAuthentication() {
    return false;
  },
  async getSecurityLevel() {
    return null;
  },
  async isPasscodeAuthAvailable() {
    return false;
  },
  async requestSharedWebCredentials() {
    throw unsupportedPolicy();
  },
  async setSharedWebCredentialsForServer() {
    throw unsupportedPolicy();
  },
});
