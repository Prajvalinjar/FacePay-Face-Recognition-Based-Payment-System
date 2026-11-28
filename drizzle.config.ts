import type { Config } from "drizzle-kit";
export default {
  schema: "./hosting/schema.ts",
  out: "./drizzle",
} satisfies Config;
