import { encryptedStorageModule } from "./libraryCredentials";

type ErrorCallback = (error?: Error) => void;
type ValueCallback = (error?: Error, value?: string) => void;

function deliver<T>(
  operation: Promise<T>,
  callback: ErrorCallback | ValueCallback | undefined,
): Promise<T> | void {
  if (!callback) return operation;
  // The published callback API gives a successful read directly to the
  // callback's first parameter, and uses that position for an error as well.
  const notify = (value: unknown) => Reflect.apply(callback, undefined, [value]);
  void operation.then(notify).catch(notify);
}

export default class EncryptedStorage {
  static setItem(key: string, value: string): Promise<void>;
  static setItem(key: string, value: string, callback: ErrorCallback): void;
  static setItem(key: string, value: string, callback?: ErrorCallback) {
    return deliver(encryptedStorageModule.setItem(key, value), callback);
  }

  static getItem(key: string): Promise<string | null>;
  static getItem(key: string, callback: ValueCallback): void;
  static getItem(key: string, callback?: ValueCallback) {
    return deliver(encryptedStorageModule.getItem(key), callback);
  }

  static removeItem(key: string): Promise<void>;
  static removeItem(key: string, callback: ErrorCallback): void;
  static removeItem(key: string, callback?: ErrorCallback) {
    return deliver(encryptedStorageModule.removeItem(key), callback);
  }

  static clear(): Promise<void>;
  static clear(callback: ErrorCallback): void;
  static clear(callback?: ErrorCallback) {
    return deliver(encryptedStorageModule.clear(), callback);
  }
}
