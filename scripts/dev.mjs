// The managed preview supplies Vite-style host flags. Pass their Next equivalents.
import { spawn } from "node:child_process";
import { createRequire } from "node:module";
const args = process.argv
  .slice(2)
  .filter((flag) => flag !== "--strictPort")
  .map((flag) => (flag === "--host" ? "--hostname" : flag));
const child = spawn(
  process.execPath,
  [
    createRequire(import.meta.url).resolve("next/dist/bin/next"),
    "dev",
    ...args,
  ],
  { stdio: "inherit" },
);
for (const signal of ["SIGTERM", "SIGINT"])
  process.on(signal, () => child.kill(signal));
child.on("exit", (code) => process.exit(code ?? 0));
