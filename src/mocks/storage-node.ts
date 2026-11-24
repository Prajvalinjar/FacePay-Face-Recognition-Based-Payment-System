import { DatabaseSync } from "node:sqlite";
import { dirname, resolve } from "node:path";
import { mkdirSync } from "node:fs";
import type { MockStorage, Snapshot } from "./storage-types";

let cached: { file: string; db: DatabaseSync } | undefined;
function database() {
  const file = process.env.PALMPASS_DB || resolve(".data/palmpass.sqlite");
  if (cached?.file === file) return cached.db;
  if (file !== ":memory:")
    mkdirSync(dirname(file), { recursive: true, mode: 0o700 });
  cached?.db.close();
  const db = new DatabaseSync(file);
  db.exec(
    "PRAGMA busy_timeout = 5000; PRAGMA journal_mode = WAL; CREATE TABLE IF NOT EXISTS mock_snapshot (id INTEGER PRIMARY KEY, version INTEGER NOT NULL, payload TEXT NOT NULL)",
  );
  cached = { file, db };
  return db;
}

export function openMockStorage(): MockStorage {
  const db = database();
  return {
    read() {
      return (
        (db
          .prepare("SELECT version,payload FROM mock_snapshot WHERE id=1")
          .get() as Snapshot | undefined) ?? null
      );
    },
    save(previous, payload) {
      const changes =
        previous === null
          ? db
              .prepare(
                "INSERT OR IGNORE INTO mock_snapshot(id, version, payload) VALUES (1,1,?)",
              )
              .run(payload).changes
          : db
              .prepare(
                "UPDATE mock_snapshot SET version=version+1, payload=? WHERE id=1 AND version=?",
              )
              .run(payload, previous).changes;
      return Number(changes) === 1;
    },
  };
}
