import React, { useEffect, useState } from "react";
import { Pressable, Text } from "react-native";
import { Database, Model, appSchema, tableSchema } from "@nozbe/watermelondb";
import SQLiteAdapter from "@nozbe/watermelondb/adapters/sqlite";

class Title extends Model {
  static table = "titles";
}
const schema = appSchema({ version: 1, tables: [tableSchema({ name: "titles", columns: [] })] });

async function checkStorage() {
  const adapter = new SQLiteAdapter({ dbName: "roku-count", schema });
  const database = new Database({ adapter, modelClasses: [Title] });
  // A normal consumer uses the database immediately and never awaits the
  // adapter's own setup promise. Both failures must still be observable.
  const count = await database
    .get("titles")
    .query()
    .fetchCount()
    .then(
      () => null,
      (error) => error,
    );
  await new Promise((done) => setTimeout(done, 0));
  const setup = await adapter.initializingPromise.then(
    () => null,
    (error) => error,
  );
  if (!count || !/SQLite storage is unavailable/.test(count.message) || setup !== count)
    throw Error("Expected an unavailable SQLite count and setup error");
}
export default function App() {
  const [status, setStatus] = useState("checking");
  useEffect(() => {
    checkStorage().then(
      () => setStatus("sqlite-rejected"),
      (error) => setStatus(String(error)),
    );
  }, []);
  return (
    <Pressable key={status} nativeID={status} hasTVPreferredFocus>
      <Text>{status}</Text>
    </Pressable>
  );
}
