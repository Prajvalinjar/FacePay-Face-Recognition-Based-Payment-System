import test from "node:test";
import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import { Miniflare } from "miniflare";

async function assertRedirect(response, path, origin) {
  const location = response.headers.get("location");
  if (location) {
    assert.equal(response.status, 307);
    assert.equal(new URL(location, origin).pathname, path);
    return;
  }
  // When loading.tsx has already streamed, the server sends a redirect signal
  // through React Flight and the router follows it after hydration.
  assert.equal(response.status, 200);
  assert.ok(
    (await response.text()).includes(
      "NEXT_REDIRECT;;" + encodeURIComponent(path),
    ),
  );
}

test("the bundled Worker enforces sessions and commits concurrent edits to D1", async () => {
  const app = new Miniflare({
    modules: true,
    scriptPath: "dist/server/index.js",
    compatibilityDate: "2026-06-01",
    compatibilityFlags: ["nodejs_compat"],
    d1Databases: ["DB"],
    bindings: { PALMPASS_MODE: "mock" },
  });
  try {
    const db = await app.getD1Database("DB");
    const migrations = (await readdir("drizzle"))
      .filter((name) => name.endsWith(".sql"))
      .sort();
    for (const file of migrations) {
      const sql = await readFile("drizzle/" + file, "utf8");
      for (const statement of sql.split("--> statement-breakpoint")) {
        if (statement.trim()) await db.prepare(statement.trim()).run();
      }
    }
    const origin = "https://workspace.example.test";
    const request = (path, options) =>
      app.dispatchFetch(origin + path, options);
    const post = (path, data, cookie = "") =>
      request(path, {
        method: "POST",
        headers: { "content-type": "application/json", origin, cookie },
        body: JSON.stringify(data),
      });
    const home = await request("/");
    assert.equal(home.status, 200);
    assert.match(await home.text(), /PalmPass/);
    assert.equal((await request("/api/records/users")).status, 401);
    const guarded = await request("/admin/users", { redirect: "manual" });
    await assertRedirect(guarded, "/login", origin);
    assert.match(await (await request("/login")).text(), /Sign in/);

    const login = await post("/api/auth/demo", { role: "admin" });
    assert.equal(login.status, 200);
    const setCookie = login.headers.get("set-cookie");
    assert.match(setCookie, /HttpOnly/i);
    const cookie = setCookie.split(";")[0];
    const session = await request("/api/auth/session", { headers: { cookie } });
    assert.equal((await session.json()).role, "admin");
    assert.equal(
      (await request("/admin/users", { headers: { cookie } })).status,
      200,
    );
    const wrongRole = await request("/store/identify", {
      headers: { cookie },
      redirect: "manual",
    });
    await assertRedirect(wrongRole, "/unauthorized", origin);

    // Parallel writes to the same database exercise the storage version check.
    const records = Array.from({ length: 4 }, (_, i) => ({
      name: "Concurrent member " + i,
      detail: "parallel" + i + "@example.test",
      status: "Active",
    }));
    const saves = await Promise.all(
      records.map((data) => post("/api/records/users", data, cookie)),
    );
    assert.ok(saves.every((result) => result.ok));
    const list = await request("/api/records/users?q=parallel", {
      headers: { cookie },
    });
    assert.equal((await list.json()).total, records.length);
    assert.ok((await post("/api/auth/logout", {}, cookie)).ok);
    assert.equal(
      (await request("/api/auth/session", { headers: { cookie } })).status,
      401,
    );
  } finally {
    await app.dispose();
  }
});
