import { build } from "esbuild";
import { mkdtemp, readFile, rename, rm, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";

// Sites accepts a Worker ES module at dist/server/index.js. Inline the adapter's
// split chunks so the exact same entry also works with plain Wrangler locally.
const root = "dist/server";
const cfg = JSON.parse(await readFile(join(root, "wrangler.json"), "utf8"));
const tmp = await mkdtemp("dist/server-bundle-");
try {
  await build({
    entryPoints: [join(root, cfg.main)],
    outfile: join(tmp, "index.js"),
    bundle: true,
    format: "esm",
    platform: "node",
    target: "es2022",
    minify: true,
    external: ["node:*", "cloudflare:*"],
    plugins: [
      {
        name: "worker-ssr-entry",
        setup(plugin) {
          // Vinext links this entry as .js even when Vite emits .mjs.
          plugin.onResolve({ filter: /\.\.\/(ssr\/)?index\.js$/ }, (args) => ({
            path: resolve(args.resolveDir, args.path.replace(/\.js$/, ".mjs")),
          }));
        },
      },
    ],
    legalComments: "eof",
    logLevel: "warning",
  });
  cfg.main = "index.js";
  cfg.upload_source_maps = false;
  await writeFile(
    join(tmp, "wrangler.json"),
    JSON.stringify(cfg, null, 2) + "\n",
  );
  await rm(root, { recursive: true });
  await rename(tmp, root);
} finally {
  await rm(tmp, { recursive: true, force: true });
}
