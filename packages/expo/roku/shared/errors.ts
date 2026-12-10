/**
 * The two error classes Expo's native modules reject with. The real classes live
 * in expo-modules-core; a companion cannot import them, so these carry the same
 * `code`, `message` and `name`, which is what an app can tell them apart by.
 */
export class CodedError extends Error {
  code: string;
  info?: unknown;
  constructor(code: string, message: string) {
    super(message);
    this.code = code;
    this.name = "CodedError";
  }
}

/** A property or method that does not exist on the running platform. */
export class UnavailabilityError extends CodedError {
  constructor(moduleName: string, propertyName: string) {
    super(
      "ERR_UNAVAILABLE",
      `The method or property ${moduleName}.${propertyName} is not available on roku, are you sure you've linked all the native dependencies properly?`,
    );
    this.name = "UnavailabilityError";
  }
}
