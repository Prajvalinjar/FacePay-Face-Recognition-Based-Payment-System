import { defineConfig } from "drizzle-kit";
export default defineConfig({
  dialect: "sqlite",
  schema: "./hosting/schema.ts",
  out: "./drizzle",
});
