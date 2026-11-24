import { sqliteTable, integer, text } from "drizzle-orm/sqlite-core";
export const snapshot = sqliteTable("mock_snapshot", {
  id: integer("id").primaryKey(),
  version: integer("version").notNull(),
  payload: text("payload").notNull(),
});
