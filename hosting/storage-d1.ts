import { env } from "cloudflare:workers";
import { gzipSync, gunzipSync } from "node:zlib";
import { Buffer } from "node:buffer";
import type { MockStorage } from "../src/mocks/storage-types";

export function openMockStorage(): MockStorage {
  const db = env.DB;
  return {
    async read() {
      const row = await db
        .prepare("SELECT version,payload FROM mock_snapshot WHERE id=1")
        .first<{ version: number; payload: string }>();
      return row
        ? {
            version: row.version,
            payload: gunzipSync(Buffer.from(row.payload, "base64")).toString(
              "utf8",
            ),
          }
        : null;
    },
    async save(previous, payload) {
      const compressed = gzipSync(payload).toString("base64");
      const statement =
        previous === null
          ? db
              .prepare(
                "INSERT OR IGNORE INTO mock_snapshot(id,version,payload) VALUES (1,1,?)",
              )
              .bind(compressed)
          : db
              .prepare(
                "UPDATE mock_snapshot SET version=version+1, payload=? WHERE id=1 AND version=?",
              )
              .bind(compressed, previous);
      const result = await statement.run();
      return result.meta.changes === 1;
    },
  };
}
