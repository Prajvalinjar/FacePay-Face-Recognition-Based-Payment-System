import { defineConfig } from "vitest/config";
import { fileURLToPath } from "node:url";
export default defineConfig({
  resolve: { alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) } },
  test: {
    include: [
      "tests/component/**/*.test.tsx",
      "tests/integration/**/*.test.ts",
      "tests/hosting/**/*.test.ts",
    ],
    environment: "node",
    env: { PALMPASS_MODE: "mock", PALMPASS_DB: ":memory:" },
  },
});
