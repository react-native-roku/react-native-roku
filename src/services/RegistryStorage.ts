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
  read(section: string, key: string): Promise<string | null> {
    return this.enqueue(async () => {
      const port = this.section(section);
      if (!port.exists(key)) return null;
      const value = port.read(key);
      return value == null ? null : section === "secure" ? this.codec().decode(value) : value;
    });
  }
  write(section: string, key: string, value: string | null): Promise<void> {
    return this.enqueue(async () => {
      const port = this.section(section),
        previous = port.exists(key) ? port.read(key) : null;
      if (value === null && previous === null) return;
      let encoded = value;
      if (value !== null && section === "secure") encoded = await this.codec().encode(value);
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
    });
  }
  private section(name: string): RegistrySectionPort {
    if (!/^[a-z][a-z0-9-]*$/.test(name))
      throw new RokuHostError("C21_STORAGE_SECTION", "Storage section must be a stable namespace");
    return this.registry.create(`${this.prefix}-${name}`);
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
