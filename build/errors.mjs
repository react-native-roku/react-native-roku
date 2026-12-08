/**
 * A mistake the user can fix (a bad flag, a missing file, an invalid
 * configuration). The CLI prints these as a single "Error: ..." line without a
 * stack trace. Any other error is treated as an internal failure and keeps its
 * stack.
 */
export class RokuUserError extends Error {
  /** @param {string} message @param {{ usage?: string }} [options] */
  constructor(message, { usage } = {}) {
    super(message);
    this.name = "RokuUserError";
    this.usage = usage;
  }
}
