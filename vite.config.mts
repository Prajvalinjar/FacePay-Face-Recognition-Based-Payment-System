import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";
import vinext from "vinext";
import { cloudflare } from "@cloudflare/vite-plugin";
import { sites } from "./scripts/vite/sites-vite-plugin";

const local = (relative: string) =>
  fileURLToPath(new URL(relative, import.meta.url));
export default defineConfig({
  define: {
    "process.env.PALMPASS_MODE": JSON.stringify(
      process.env.PALMPASS_MODE || "mock",
    ),
  },
  resolve: {
    alias: [
      {
        find: "@/mocks/storage-node",
        replacement: local("./hosting/storage-d1.ts"),
      },
      { find: "@", replacement: local("./src") },
    ],
  },
  plugins: [
    vinext(),
    sites({ mockAuth: false }),
    cloudflare({
      viteEnvironment: { name: "rsc", childEnvironments: ["ssr"] },
      inspectorPort: false,
      config: {
        name: "palmpass-workspace",
        main: "./hosting/worker.ts",
        compatibility_date: "2026-06-01",
        compatibility_flags: ["nodejs_compat"],
        vars: { PALMPASS_MODE: "mock" },
        d1_databases: [
          {
            binding: "DB",
            database_name: "palmpass-workspace",
            database_id: "00000000-0000-4000-8000-000000000000",
          },
        ],
      },
    }),
  ],
});
