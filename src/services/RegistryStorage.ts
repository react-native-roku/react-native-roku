import { RokuHostError } from "../scene/sceneGraph.types";
import type { DeviceStorage, DeviceStorageSync } from "./DeviceServices";
export interface RegistrySectionPort {
  /** The keys of the section; the Roku SDK's `getKeyList`. */
  getKeyList?(): string[];
  read(key: string): string | null;
  write(key: string, value: string): boolean;
  delete(key: string): boolean;
  exists(key: string): boolean;
}
export interface RegistryPort {
  create(section: string): RegistrySectionPort;
  flush(): Promise<boolean>;
}
export interface SecretCodec {
  encode(value: string): Promise<string>;
  decode(value: string): Promise<string>;
}
// The dot keeps this physical section outside the public section name grammar.
const libraryCredentialSection = "secure.library";

/** Serialized writes resolve only after the native registry confirms its durable flush. */
export class RegistryStorage implements DeviceStorage {
  private pending: Promise<unknown> = Promise.resolve();
  private failed = false;
  constructor(
    private readonly registry: RegistryPort,
    private readonly secrets?: SecretCodec,
    private readonly prefix = "react-native-roku",
  ) {}
  private flushing: Promise<void> | undefined;
  /** Synchronous reads and writes of plain sections. One flush covers every write made before it starts. */
  readonly sync: DeviceStorageSync = {
    keys: (section) => {
      const port = this.syncSection(section);
      if (!port.getKeyList)
        throw new RokuHostError(
          "C21_STORAGE_HOST",
          "The registry cannot list the keys of a section",
        );
      return port.getKeyList();
    },
    read: (section, key) => {
      const port = this.syncSection(section);
      return port.exists(key) ? port.read(key) : null;
    },
    write: (section, key, value) => {
      const port = this.syncSection(section);
      if (value === null ? port.exists(key) && !port.delete(key) : !port.write(key, value))
        throw new RokuHostError("C21_STORAGE_WRITE", "The native registry refused the write");
      this.flushing ??= this.enqueue(async () => {
        // Writes made until now are in the registry; later ones start a new flush.
        this.flushing = undefined;
        if (!(await this.registry.flush()))
          throw new RokuHostError(
            "C21_STORAGE_FLUSH",
            "The native registry did not confirm persistence",
          );
      });
      return this.flushing;
    },
  };
  readonly credentials: NonNullable<DeviceStorage["credentials"]> = {
    read: (namespace) =>
      this.enqueue(() => this.readValue(this.credentialSection(namespace), namespace, true)),
    update: (namespace, change) =>
      this.enqueue(async () => {
        const port = this.credentialSection(namespace);
        const previous = await this.readValue(port, namespace, true);
        const next = change(previous);
        if (next !== previous) await this.writeValue(port, namespace, next, true);
      }),
  };
  private syncSection(section: string): RegistrySectionPort {
    if (section === "secure")
      throw new RokuHostError(
        "C21_SECRET_STORAGE",
        "Credentials are encrypted asynchronously; there is no synchronous secure storage",
      );
    if (this.failed)
      throw new RokuHostError("C21_STORAGE_RECOVERY", "Persistent storage awaits app recovery");
    return this.section(section);
  }
  keys(section: string): Promise<string[]> {
    return this.enqueue(async () => this.sync.keys(section));
  }
  read(section: string, key: string): Promise<string | null> {
    return this.enqueue(() => this.readValue(this.section(section), key, section === "secure"));
  }
  write(section: string, key: string, value: string | null): Promise<void> {
    return this.enqueue(() =>
      this.writeValue(this.section(section), key, value, section === "secure"),
    );
  }
  private readValue(
    port: RegistrySectionPort,
    key: string,
    encrypted: boolean,
  ): Promise<string | null> {
    const value = port.exists(key) ? port.read(key) : null;
    return encrypted && value !== null ? this.codec().decode(value) : Promise.resolve(value);
  }
  private async writeValue(
    port: RegistrySectionPort,
    key: string,
    value: string | null,
    encrypted: boolean,
  ): Promise<void> {
    const previous = port.exists(key) ? port.read(key) : null;
    const encoded = encrypted && value !== null ? await this.codec().encode(value) : value;
    if (encoded === previous) return;
    const apply = (next: string | null) =>
      next === null ? !port.exists(key) || port.delete(key) : port.write(key, next);
    let failure: unknown;
    try {
      if (!apply(encoded) || !(await this.registry.flush()))
        throw new RokuHostError(
          "C21_STORAGE_FLUSH",
          "The native registry did not confirm persistence",
        );
      return;
    } catch (error) {
      failure = error;
    }
    try {
      if (!apply(previous) || !(await this.registry.flush()))
        throw new Error("rollback not confirmed");
    } catch {
      this.failed = true;
      throw new RokuHostError(
        "C21_STORAGE_RECOVERY",
        "A failed registry write could not be rolled back; reopen the app before using persistent state",
      );
    }
    throw failure;
  }
  private section(name: string): RegistrySectionPort {
    if (!/^[a-z][a-z0-9-]*$/.test(name))
      throw new RokuHostError("C21_STORAGE_SECTION", "Storage section must be a stable namespace");
    return this.registry.create(`${this.prefix}-${name}`);
  }
  private credentialSection(namespace: string): RegistrySectionPort {
    if (!/^[a-z][a-z0-9-]*$/.test(namespace))
      throw new RokuHostError("C21_STORAGE_SECTION", "Credentials need a stable namespace");
    this.codec();
    return this.registry.create(`${this.prefix}-${libraryCredentialSection}`);
  }
  private codec(): SecretCodec {
    if (!this.secrets)
      throw new RokuHostError("C21_SECRET_STORAGE", "Device credential encryption is unavailable");
    return this.secrets;
  }
  private enqueue<T>(work: () => Promise<T>): Promise<T> {
    const operation = this.pending.then(() => {
      if (this.failed)
        throw new RokuHostError("C21_STORAGE_RECOVERY", "Persistent storage awaits app recovery");
      return work();
    });
    this.pending = operation.catch(() => undefined);
    return operation;
  }
}
