import { expect, it, describe, vi, afterEach } from "vitest";
import { NextRequest } from "next/server";
import { GET, POST, PATCH } from "@/app/api/[...path]/route";
import { callService } from "@/lib/api/server";
import { parseResponse } from "@/lib/api/protocol";
const base = "http://localhost:3000";
async function req(
  method: "GET" | "POST" | "PATCH",
  path: string,
  body?: unknown,
  cookie = "",
  origin = base,
) {
  const request = new NextRequest(base + "/api/" + path, {
    method,
    headers: { origin, "content-type": "application/json", cookie },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { GET, POST, PATCH }[method](request, {
    params: Promise.resolve({ path: path.split("?")[0].split("/") }),
  });
}
async function demo(role: string) {
  const res = await req("POST", "auth/demo", { role });
  expect(res.status).toBe(200);
  return res.headers.get("set-cookie")!.split(";")[0];
}
const sample = () => ({ source: "fixture", sampleId: crypto.randomUUID() });
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});
describe("REST boundary", () => {
  it("registers, prevents duplicates, validates credentials, resets once and revokes sessions", async () => {
    const user = {
      name: "Test Member",
      email: "member@testing.test",
      password: "NewPassword-123",
      phone: "",
      role: "user",
    };
    expect((await req("POST", "auth/register", user)).status).toBe(201);
    expect((await req("POST", "auth/register", user)).status).toBe(409);
    expect(
      (await req("POST", "auth/login", { ...user, password: "wrong" })).status,
    ).toBe(401);
    const login = await req("POST", "auth/login", user);
    expect(login.headers.get("set-cookie")).toContain("HttpOnly");
    const cookie = login.headers.get("set-cookie")!.split(";")[0];
    const forgotten = await (
      await req("POST", "auth/forgot", { email: user.email })
    ).json();
    const change = {
      token: forgotten.demoResetToken,
      password: "Replacement-123",
    };
    expect((await req("POST", "auth/reset", change)).status).toBe(200);
    expect((await req("POST", "auth/reset", change)).status).toBe(400);
    expect((await req("GET", "auth/session", undefined, cookie)).status).toBe(
      401,
    );
  });
  it("enforces role scope, cross-origin mutation rejection, logout and session expiry", async () => {
    const cookie = await demo("store");
    expect((await req("GET", "records/users", undefined, cookie)).status).toBe(
      403,
    );
    expect(
      (await req("GET", "records/devices", undefined, cookie)).status,
    ).toBe(200);
    expect(
      (
        await req(
          "POST",
          "auth/logout",
          {},
          cookie,
          "https://unrelated.example",
        )
      ).status,
    ).toBe(403);
    expect((await req("POST", "auth/logout", {}, cookie)).status).toBe(200);
    expect((await req("GET", "auth/session", undefined, cookie)).status).toBe(
      401,
    );
    const token = await demo("user");
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(Date.now() + 3601000);
    expect((await req("GET", "auth/session", undefined, token)).status).toBe(
      401,
    );
  });
  it("requires consent and multiple distinct captures; repeated submission is idempotent", async () => {
    const cookie = await demo("user");
    expect(
      (await req("POST", "enrollment/start", { consent: false }, cookie))
        .status,
    ).toBe(422);
    const job = await (
      await req("POST", "enrollment/start", { consent: true }, cookie)
    ).json();
    const capture = sample();
    for (const [index, s] of [capture, capture, sample(), sample()].entries()) {
      const r = await (
        await req(
          "POST",
          "enrollment/capture",
          { id: job.id, capture: s },
          cookie,
        )
      ).json();
      expect(r.count).toBe([1, 1, 2, 3][index]);
    }
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(Date.now() + 2000);
    expect(
      (
        await (
          await req("GET", "enrollment/status/" + job.id, undefined, cookie)
        ).json()
      ).status,
    ).toBe("completed");
  });
  it("returns simulated matched/unknown results, logs timeout and denies a foreign device", async () => {
    const cookie = await demo("store");
    for (const scenario of ["Matched", "Unknown", "Timeout"]) {
      const body = { deviceId: "DEV-101", capture: sample(), scenario };
      const r = await req("POST", "identification", body, cookie);
      expect(r.status).toBe(scenario === "Timeout" ? 408 : 200);
      const logs = await (
        await req(
          "GET",
          "records/identifications?q=" + body.capture.sampleId,
          undefined,
          cookie,
        )
      ).json();
      expect(logs.total).toBe(1);
      expect(logs.items[0].status).toBe(scenario);
      if (scenario !== "Matched") expect(logs.items[0].userId).toBeUndefined();
    }
    expect(
      (
        await req(
          "POST",
          "identification",
          { deviceId: "DEV-102", capture: sample() },
          cookie,
        )
      ).status,
    ).toBe(409);
  });
  it("requires approval for registered store owners and enforces scoped store edits", async () => {
    const account = {
      role: "store",
      name: "Shop Owner",
      email: "owner@testing.test",
      password: "Storepass-123",
      phone: "",
    };
    expect((await req("POST", "auth/register", account)).status).toBe(201);
    expect((await req("POST", "auth/login", account)).status).toBe(403);
    const admin = await demo("admin");
    const row = (
      await (
        await req(
          "GET",
          "records/owners?q=owner@testing.test",
          undefined,
          admin,
        )
      ).json()
    ).items[0];
    expect(
      (
        await req(
          "PATCH",
          "records/owners/" + row.id,
          { ...row, status: "Active" },
          admin,
        )
      ).status,
    ).toBe(200);
    const owner = (await req("POST", "auth/login", account)).headers
      .get("set-cookie")!
      .split(";")[0];
    const store = await (
      await req(
        "POST",
        "records/stores",
        { name: "East Market", detail: "East Avenue", status: "Active" },
        owner,
      )
    ).json();
    expect(store.userId).toBe(row.id);
    expect(
      (
        await req(
          "PATCH",
          "records/stores/STR-101",
          { name: "Forbidden", detail: "Elsewhere", status: "Active" },
          owner,
        )
      ).status,
    ).toBe(404);
  });
  it("fails closed for unavailable FastAPI, with no synthetic fallback", async () => {
    vi.stubEnv("PALMPASS_MODE", "fastapi");
    vi.stubEnv("FASTAPI_BASE_URL", "http://service.invalid");
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new TypeError("network")));
    await expect(
      callService({
        path: "auth/session",
        method: "GET",
        params: new URLSearchParams(),
        body: undefined,
        token: "sample",
      }),
    ).rejects.toMatchObject({ status: 502 });
    await expect(
      callService({
        path: "auth/demo",
        method: "POST",
        params: new URLSearchParams(),
        body: { role: "admin" },
        token: "",
      }),
    ).rejects.toMatchObject({ status: 404 });
  });
});
describe("proposed FastAPI adapter contract", () => {
  it("forwards only the FacePay cookie and removes unknown response fields", async () => {
    vi.stubEnv("PALMPASS_MODE", "fastapi");
    vi.stubEnv("FASTAPI_BASE_URL", "https://api.example.test/v1");
    const fetcher = vi
      .fn()
      .mockResolvedValue(
        Response.json(
          {
            id: "a",
            name: "Admin",
            phone: "",
            email: "admin@example.test",
            role: "admin",
            internal: "private",
          },
          {
            headers: {
              "set-cookie":
                "facepay_session=rotated; HttpOnly; Secure; Path=/",
            },
          },
        ),
      );
    vi.stubGlobal("fetch", fetcher);
    const result = await callService({
      path: "auth/login",
      method: "POST",
      params: new URLSearchParams(),
      body: { email: "admin@example.test", password: "example" },
      token: "existing",
    });
    expect(result.session).toBe("rotated");
    expect(result.data).not.toHaveProperty("internal");
    expect(fetcher.mock.calls[0][1].headers.get("Cookie")).toBe(
      "facepay_session=existing",
    );
  });
  it("rejects a malformed identification and blocks simulated input in live mode", async () => {
    vi.stubEnv("PALMPASS_MODE", "fastapi");
    vi.stubEnv("FASTAPI_BASE_URL", "https://api.example.test");
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(Response.json({ status: "Matched" })),
    );
    const call = {
      path: "identification",
      method: "POST",
      params: new URLSearchParams(),
      body: {},
      token: "a",
    };
    await expect(callService(call)).rejects.toMatchObject({ status: 502 });
    await expect(
      callService({ ...call, body: { capture: sample() } }),
    ).rejects.toMatchObject({ status: 422 });
  });

  it("permits admin/merchants routes in proxy allowlist without loosening invalid routes or methods", async () => {
    vi.stubEnv("PALMPASS_MODE", "fastapi");
    vi.stubEnv("FASTAPI_BASE_URL", "https://api.example.test/api/v1");
    const merchantRow = {
      user_id: "USR-STORE_01",
      name: "Sunrise Mart",
      email: "sunrise@facepay.local",
      status: "pending",
      store_id: null,
      device_id: null,
    };
    const decisionResult = {
      user_id: "USR-STORE_01",
      name: "Sunrise Mart",
      email: "sunrise@facepay.local",
      status: "active",
      store_id: "STR-1234",
      store_name: "Sunrise Mart",
      store_status: "Active",
      device_id: "DEV-5678",
      device_name: "Sunrise Mart - POS Terminal #01",
      device_status: "Active",
      wallet_id: "WLT-1",
      store_provisioned: true,
      device_provisioned: true,
      idempotent: false,
    };

    const fetcher = vi.fn().mockImplementation((input: string | URL) => {
      const url = String(input);
      if (url.includes("/admin/merchants/USR-STORE_01/decision")) {
        return Promise.resolve(Response.json(decisionResult));
      }
      return Promise.resolve(Response.json([merchantRow]));
    });
    vi.stubGlobal("fetch", fetcher);

    const listRes = await req("GET", "admin/merchants?status_filter=pending", undefined, "facepay_session=adm");
    expect(listRes.status).toBe(200);
    expect(await listRes.json()).toHaveLength(1);

    const decRes = await req(
      "POST",
      "admin/merchants/USR-STORE_01/decision",
      { decision: "approve", notes: "Verified" },
      "facepay_session=adm",
    );
    expect(decRes.status).toBe(200);
    expect((await decRes.json()).store_id).toBe("STR-1234");

    // Disallowed methods / paths remain blocked
    expect((await req("POST", "admin/merchants", {}, "facepay_session=adm")).status).toBe(405);
    expect((await req("GET", "admin/merchants/USR-STORE_01/decision", undefined, "facepay_session=adm")).status).toBe(405);
    expect((await req("GET", "admin/merchants/USR-STORE_01/extra", undefined, "facepay_session=adm")).status).toBe(404);
    expect((await req("GET", "admin/unknown", undefined, "facepay_session=adm")).status).toBe(404);
  });

  it("validates admin/merchants and admin/merchants/{id}/decision response contracts", () => {
    const parsedList = parseResponse("admin/merchants", "GET", [
      {
        user_id: "USR-1",
        name: "Demo Store",
        email: "store@facepay.local",
        status: "pending",
        store_id: null,
        device_id: null,
      },
    ]);
    expect(Array.isArray(parsedList)).toBe(true);
    expect(() => parseResponse("admin/merchants", "GET", { invalid: true })).toThrow();

    const parsedDecision = parseResponse("admin/merchants/USR-1/decision", "POST", {
      user_id: "USR-1",
      name: "Demo Store",
      email: "store@facepay.local",
      status: "rejected",
      store_id: null,
      device_id: null,
      store_provisioned: false,
      device_provisioned: false,
      idempotent: false,
    });
    expect(parsedDecision).toMatchObject({ user_id: "USR-1", status: "rejected" });
    expect(() =>
      parseResponse("admin/merchants/USR-1/decision", "POST", { status: "active" }),
    ).toThrow();
  });
});
it("keeps failed processing out of the active template inventory", async () => {
  const cookie = await demo("user");
  const count = async () =>
    (
      await (
        await req("GET", "records/templates?status=Active", undefined, cookie)
      ).json()
    ).total;
  const before = await count();
  const job = await (
    await req(
      "POST",
      "enrollment/start",
      { consent: true, scenario: "failure" },
      cookie,
    )
  ).json();
  for (let i = 0; i < job.required; i++)
    await req(
      "POST",
      "enrollment/capture",
      { id: job.id, capture: sample() },
      cookie,
    );
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(Date.now() + 2000);
  expect(
    (
      await (
        await req("GET", "enrollment/status/" + job.id, undefined, cookie)
      ).json()
    ).status,
  ).toBe("failed");
  expect(await count()).toBe(before);
});
