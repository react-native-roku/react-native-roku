export type SQL = string;
export type SQLiteArg = string | boolean | number | null;
export type SQLiteQuery = [SQL, SQLiteArg[]];

interface SQLiteOptions<Schema, Migrations> {
  schema: Schema;
  migrations?: Migrations;
  dbName?: string;
  jsi?: boolean;
  usesExclusiveLocking?: boolean;
  migrationEvents?: { onStart(): void; onSuccess(): void; onError(error: Error): void };
  onSetUpError?: (error: Error) => void;
}

type FailureCallback = (result: { error: Error }) => void;

/** WatermelonDB's DatabaseAdapterCompat turns each result callback into the caller's
 * promise. Roku has no SQLite database to open, query, reset or write. */
export default class SQLiteAdapter<Schema = unknown, Migrations = never> {
  static readonly adapterType = "sqlite";
  readonly schema: Schema;
  readonly migrations?: Migrations;
  readonly dbName: string;
  readonly initializingPromise: Promise<void>;
  private readonly error = new Error("WatermelonDB SQLite storage is unavailable on Roku");

  constructor(options: SQLiteOptions<Schema, Migrations>) {
    this.schema = options.schema;
    this.migrations = options.migrations;
    this.dbName = options.dbName ?? "watermelon";
    this.initializingPromise = Promise.resolve().then(() => {
      options.onSetUpError?.(this.error);
      throw this.error;
    });
    // WatermelonDB starts setup in the constructor. Database and its queries
    // do not await setup, but a caller can still observe its original rejection.
    void this.initializingPromise.catch(() => {});
  }

  private fail(...args: [...unknown[], FailureCallback]): void {
    const callback = args[args.length - 1] as FailureCallback;
    callback({ error: this.error });
  }

  find = this.fail;
  query = this.fail;
  queryIds = this.fail;
  unsafeQueryRaw = this.fail;
  count = this.fail;
  batch = this.fail;
  getDeletedRecords = this.fail;
  destroyDeletedRecords = this.fail;
  unsafeLoadFromSync = this.fail;
  provideSyncJson = this.fail;
  unsafeResetDatabase = this.fail;
  unsafeExecute = this.fail;
  getLocal = this.fail;
  setLocal = this.fail;
  removeLocal = this.fail;

  testClone(_options?: Partial<SQLiteOptions<Schema, Migrations>>): Promise<never> {
    return Promise.reject(this.error);
  }
}
