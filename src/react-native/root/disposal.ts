type Attempt = (work: () => void, retain?: boolean) => void;

/**
 * Cleanup owners that retire independently. One failing owner cannot prevent
 * another from retiring; only failed actions remain for a later attempt, and
 * successful cleanup is never replayed, including during reentrant callbacks.
 */
export class RetryableCleanup {
  private readonly pending = new Set<() => void>();
  private running = false;

  get empty(): boolean {
    return this.pending.size === 0;
  }

  /** A cleanup pass is in progress (a provider callback reentered it). */
  get busy(): boolean {
    return this.running;
  }

  add(work: (() => void) | undefined): void {
    if (work) this.pending.add(work);
  }

  /**
   * Let `prepare` attempt one-time work and register owners, then attempt
   * every pending action. Throws the first failure once all were attempted.
   */
  run(prepare: (attempt: Attempt) => void): void {
    this.running = true;
    const failures: unknown[] = [];
    const attempt: Attempt = (work, retain = true) => {
      try {
        work();
        this.pending.delete(work);
      } catch (error) {
        failures.push(error);
        if (retain) this.pending.add(work);
      }
    };
    try {
      prepare(attempt);
      for (const work of [...this.pending]) attempt(work);
    } finally {
      this.running = false;
    }
    if (failures.length) throw failures[0];
  }
}
