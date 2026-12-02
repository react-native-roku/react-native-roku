import { expect, it, vi } from "vitest";
import SQLiteAdapter from "./watermelonSQLite";

it("reports one setup failure and preserves the rejection for a late observer", async () => {
  const onSetUpError = vi.fn();
  const schema = { version: 1 };
  const db = new SQLiteAdapter({ schema, dbName: "catalog", onSetUpError });
  // Let an unobserved eager rejection reach the host's unhandled-rejection
  // check before attaching our own observer.
  await new Promise<void>((done) => setTimeout(done, 0));
  expect(db.schema).toBe(schema);
  expect(db.dbName).toBe("catalog");
  expect(onSetUpError).toHaveBeenCalledOnce();
  const [error] = onSetUpError.mock.calls[0];
  expect(error.message).toMatch(/SQLite storage is unavailable on Roku/);
  await expect(db.initializingPromise).rejects.toBe(error);
  await expect(db.testClone()).rejects.toBe(error);
});

it("returns read and write failures to WatermelonDB's result callback", () => {
  const db = new SQLiteAdapter({ schema: { version: 1 } });
  const callback = vi.fn();
  db.count({ table: "titles" }, callback);
  db.batch([], callback);
  db.unsafeResetDatabase(callback);
  db.getLocal("revision", callback);
  expect(callback).toHaveBeenCalledTimes(4);
  for (const [result] of callback.mock.calls) {
    expect(result).toEqual({ error: expect.any(Error) });
    expect(result.error.message).toMatch(/SQLite storage is unavailable/);
  }
});
