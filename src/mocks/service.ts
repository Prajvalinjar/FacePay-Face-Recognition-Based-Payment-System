import { z } from "zod";
import {
  resources,
  type Resource,
  type Person,
  type Role,
  type Item,
  type Page,
} from "@/types";
import {
  registerSchema,
  loginSchema,
  profileSchema,
  resetSchema,
  settingsSchema,
  captureSchema,
  name,
  email,
} from "@/lib/validation";
import { statuses } from "@/lib/config";
import { digest, secret, hashPassword, checkPassword } from "@/lib/auth/crypto";
import { ApiError, requireCondition as ensure } from "@/lib/api/errors";
import { withMockState } from "./persistence";
import { blankState, type Account, type State } from "./fixtures";
import { overview, scoped } from "./metrics";

export const demoPassword = "FacePay-Demo-2026";
const id = (prefix: string) => prefix + "-" + crypto.randomUUID().slice(0, 12);
const stamp = () => new Date().toISOString();
const publicPerson = ({ id, name, email, role, phone }: Account): Person => ({
  id,
  name,
  email,
  role,
  phone,
});
export interface Reply {
  data: unknown;
  session?: string | null;
  status?: number;
  requestId?: string;
}
export interface Call {
  path: string;
  method: string;
  params: URLSearchParams;
  body: unknown;
  token: string;
  requestId?: string;
}
function audit(s: State, action: string, who: string) {
  s.records.audit.unshift({
    id: id("AUD"),
    name: action,
    detail: who,
    status: "Recorded",
    created: stamp(),
  });
}
async function openSession(s: State, a: Account): Promise<Reply> {
  ensure(
    a.status === "Active",
    403,
    "Your account must be approved and active before sign-in.",
  );
  const session = secret();
  s.sessions[await digest(session)] = {
    id: a.id,
    expires: Date.now() + 3600000,
  };
  audit(s, "Signed in", a.name);
  return { data: publicPerson(a), session };
}
function accountRow(a: Account): Item {
  return {
    id: a.id,
    name: a.name,
    detail: a.email,
    status: a.status,
    created: stamp(),
  };
}
function guard(person: Person, roles: Role[]) {
  ensure(
    roles.includes(person.role),
    403,
    "Your role cannot access this resource.",
  );
}
function list(
  rows: Item[],
  params: URLSearchParams,
  defaultSize: number,
): Page {
  // Deduplicate items by stable ID to prevent duplicate key collisions
  const seenIds = new Set<string>();
  const dedupedRows: Item[] = [];
  for (const r of rows) {
    if (r?.id && !seenIds.has(r.id)) {
      seenIds.add(r.id);
      dedupedRows.push(r);
    } else if (!r?.id) {
      dedupedRows.push(r);
    }
  }

  const q = (params.get("q") || "").toLowerCase();
  const status = params.get("status");
  const sort = params.get("sort");
  const filtered = dedupedRows
    .filter(
      (r) =>
        (!status || r.status === status) &&
        [r.name, r.id, r.detail, r.storeId, r.deviceId].some((v) =>
          v?.toLowerCase().includes(q),
        ),
    )
    .sort((a, b) =>
      sort === "name"
        ? a.name.localeCompare(b.name)
        : sort === "oldest"
          ? a.created.localeCompare(b.created)
          : b.created.localeCompare(a.created),
    );
  const size = Math.min(
    100,
    Math.max(1, Number(params.get("size")) || defaultSize),
  );
  const pages = Math.max(1, Math.ceil(filtered.length / size));
  const page = Math.min(
    pages,
    Math.max(1, Math.floor(Number(params.get("page")) || 1)),
  );
  return {
    items: filtered.slice((page - 1) * size, page * size),
    total: filtered.length,
    page,
    pages,
  };
}
const editable = ["users", "owners", "stores", "devices", "templates"];
async function recordRoute(
  s: State,
  a: Account,
  call: Call,
  key: Resource,
  rowId?: string,
): Promise<Reply> {
  const { method, params } = call;
  const allowed: Record<Role, Resource[]> = {
    admin: [...resources],
    store: ["stores", "devices", "identifications"],
    user: ["enrollments", "templates", "identifications"],
    agent: ["enrollments", "templates", "identifications"],
  };
  ensure(allowed[a.role].includes(key), 403, "Restricted directory.");
  const visible = scoped(s.records, key, a);
  if (method === "GET")
    return { data: list(visible, params, s.settings.pageSize) };
  ensure(method === "POST" || method === "PATCH", 405, "Unsupported action.");
  ensure(
    editable.includes(key) &&
      (a.role === "admin" || (a.role === "store" && key === "stores")),
    403,
    "Editing is restricted.",
  );
  const existing = visible.find((r) => r.id === rowId);
  if (method === "PATCH") ensure(existing, 404, "Record no longer available.");
  if (method === "POST")
    ensure(!rowId && key !== "templates", 400, "Unsupported record creation.");
  const body = z
    .object({
      name,
      detail: z.string().trim().min(2).max(150),
      status: z.string(),
      storeId: z.string().optional(),
      userId: z.string().optional(),
    })
    .parse(call.body);
  ensure(
    (statuses[key] as readonly string[]).includes(body.status),
    422,
    "Choose a valid status.",
  );
  if (a.role === "store")
    ensure(
      body.status === (existing?.status ?? "Active"),
      403,
      "Only administrators can change store status.",
    );
  if (key === "devices")
    ensure(
      s.records.stores.some((x) => x.id === body.storeId),
      422,
      "Choose a registered store.",
    );
  if (key === "stores")
    ensure(
      s.records.owners.some(
        (x) => x.id === (a.role === "store" ? a.id : body.userId),
      ),
      422,
      "Choose a registered store owner.",
    );
  if (key === "users" || key === "owners") {
    body.detail = email.parse(body.detail);
    ensure(
      !s.accounts.some((x) => x.id !== rowId && x.email === body.detail) &&
        ![...s.records.users, ...s.records.owners].some(
          (x) => x.id !== rowId && x.detail === body.detail,
        ),
      409,
      "Email address already registered.",
    );
  }
  const row: Item = {
    ...existing,
    id: existing?.id ?? id(key.toUpperCase().slice(0, 3)),
    created: existing?.created ?? stamp(),
    name: key === "templates" && existing ? existing.name : body.name,
    detail: key === "templates" && existing ? existing.detail : body.detail,
    status: body.status,
    ...(key === "stores"
      ? { userId: a.role === "store" ? a.id : body.userId }
      : {}),
    ...(key === "devices" ? { storeId: body.storeId } : {}),
  };
  if (existing) Object.assign(existing, row);
  else s.records[key].unshift(row);
  if (key === "users" || key === "owners") {
    let acc = s.accounts.find((x) => x.id === row.id);
    if (!acc) {
      acc = {
        id: row.id,
        name: row.name,
        email: row.detail,
        phone: "",
        role: key === "users" ? "user" : "store",
        hash: await hashPassword(secret()),
        status: row.status,
      };
      s.accounts.push(acc);
    }
    Object.assign(acc, {
      name: row.name,
      email: row.detail,
      status: row.status,
    });
    if (row.status !== "Active")
      for (const [token, session] of Object.entries(s.sessions))
        if (session.id === row.id) delete s.sessions[token];
  }
  audit(s, (existing ? "Updated " : "Created ") + key + " · " + row.id, a.name);
  return { data: row };
}
async function dispatch(s: State, call: Call): Promise<Reply> {
  const { path, method, body, params } = call;
  const route = method + " " + path;
  if (route === "POST auth/register") {
    const v = registerSchema.parse(body);
    ensure(
      !s.accounts.some((a) => a.email === v.email) &&
        ![...s.records.users, ...s.records.owners].some(
          (r) => r.detail === v.email,
        ),
      409,
      "Email address already registered.",
    );
    const a: Account = {
      id: id(v.role === "user" ? "USR" : "OWN"),
      name: v.name,
      email: v.email,
      phone: v.phone,
      role: v.role,
      status: v.role === "store" ? "Pending" : "Active",
      hash: await hashPassword(v.password),
    };
    s.accounts.push(a);
    s.records[a.role === "user" ? "users" : "owners"].unshift(accountRow(a));
    audit(s, "Account registered", a.name);
    return { data: { pending: a.role === "store" }, status: 201 };
  }
  if (route === "POST auth/login") {
    const v = loginSchema.parse(body);
    const a = s.accounts.find((x) => x.email === v.email);
    if (!a || !(await checkPassword(v.password, a.hash))) {
      throw new ApiError(401, "Invalid email or password", "INVALID_CREDENTIALS");
    }
    if (a.status === "Pending") {
      throw new ApiError(403, "Account is pending administrative approval", "ACCOUNT_PENDING");
    }
    if (a.status !== "Active") {
      throw new ApiError(403, "Account is " + a.status.toLowerCase(), "ACCOUNT_DISABLED");
    }
    return openSession(s, a);
  }
  if (route === "POST auth/demo") {
    const role = z
      .object({ role: z.enum(["user", "store", "admin"]) })
      .parse(body).role;
    const a = s.accounts.find(
      (x) => x.email === role + "@facepay.test" || x.email === role + "@palmpass.test",
    );
    ensure(a, 404, "Demo account unavailable.");
    return openSession(s, a);
  }
  if (route === "POST auth/forgot") {
    const v = z.object({ email }).parse(body);
    const a = s.accounts.find((x) => x.email === v.email);
    if (!a) return { data: {} };
    const token = secret();
    s.resets[await digest(token)] = { id: a.id, expires: Date.now() + 600000 };
    return { data: { demoResetToken: token } };
  }
  if (route === "POST auth/reset") {
    const v = resetSchema.parse(body);
    const key = await digest(v.token);
    const reset = s.resets[key];
    ensure(
      reset && reset.expires > Date.now(),
      400,
      "This reset link has expired or was already used.",
    );
    const a = s.accounts.find((x) => x.id === reset.id)!;
    a.hash = await hashPassword(v.password);
    for (const [k, r] of Object.entries(s.resets))
      if (r.id === a.id) delete s.resets[k];
    for (const [k, r] of Object.entries(s.sessions))
      if (r.id === a.id) delete s.sessions[k];
    audit(s, "Password reset", a.name);
    return { data: { ok: true } };
  }
  const key = await digest(call.token);
  const session = s.sessions[key];
  const a =
    session &&
    s.accounts.find(
      (x) =>
        x.id === session.id &&
        x.status === "Active" &&
        session.expires > Date.now(),
    );
  if (route === "POST auth/logout") {
    delete s.sessions[key];
    return { data: { ok: true }, session: null };
  }
  ensure(a, 401, "Your session has ended. Sign in again.");
  if (route === "GET auth/session")
    return { data: { ...publicPerson(a), workspace: s.settings.workspace } };
  if (route === "PATCH profile") {
    const v = profileSchema.parse(body);
    Object.assign(a, v);
    const row = [...s.records.users, ...s.records.owners].find(
      (r) => r.id === a.id,
    );
    if (row) row.name = a.name;
    audit(s, "Profile updated", a.name);
    return { data: publicPerson(a) };
  }
  if (route === "GET dashboard")
    return {
      data: overview(s.records, params.get("days") === "30" ? 30 : 7, a),
    };
  if (route === "GET settings") {
    guard(a, ["admin"]);
    return { data: s.settings };
  }
  if (route === "PATCH settings") {
    guard(a, ["admin"]);
    s.settings = settingsSchema.parse(body);
    audit(s, "Workspace settings updated", a.name);
    return { data: s.settings };
  }
  const [group, resource, rowId] = path.split("/");
  if (group === "records" && resources.includes(resource as Resource))
    return recordRoute(s, a, call, resource as Resource, rowId);
  if (route === "POST enrollment/start") {
    guard(a, ["user"]);
    const v = z
      .object({
        consent: z.literal(true),
        scenario: z.enum(["success", "failure"]).optional(),
      })
      .parse(body);
    const jobId = id("ENR");
    const job = {
      id: jobId,
      userId: a.id,
      status: "capturing" as const,
      count: 0,
      required: 3,
      samples: [],
      finish: 0,
      fail: v.scenario === "failure",
    };
    s.jobs[jobId] = job;
    s.records.enrollments.unshift({
      id: jobId,
      userId: a.id,
      name: a.name,
      detail: "Consent recorded · 0 samples",
      status: "Capturing",
      created: stamp(),
    });
    audit(s, "Enrollment consent recorded", a.name);
    return { data: jobView(job) };
  }
  if (route === "POST enrollment/capture") {
    guard(a, ["user"]);
    const v = z.object({ id: z.string(), capture: captureSchema }).parse(body);
    const job = s.jobs[v.id];
    ensure(job && job.userId === a.id, 404, "Enrollment unavailable.");
    if (job.samples.includes(v.capture.sampleId)) return { data: jobView(job) };
    ensure(
      job.status === "capturing",
      409,
      "Enrollment is already processing.",
    );
    job.samples.push(v.capture.sampleId);
    job.count++;
    const row = s.records.enrollments.find((r) => r.id === job.id)!;
    row.detail = job.count + " samples received";
    if (job.count >= job.required) {
      job.status = "processing";
      job.finish = Date.now() + 1000;
      row.status = "Processing";
    }
    return { data: jobView(job) };
  }
  if (route === "POST enrollment/batch") {
    guard(a, ["user"]);
    const v = z
      .object({ id: z.string(), captures: z.array(captureSchema).min(1).max(8) })
      .parse(body);
    const job = s.jobs[v.id];
    ensure(job && job.userId === a.id, 404, "Enrollment unavailable.");
    ensure(
      job.status === "capturing",
      409,
      "Enrollment is already processing.",
    );
    let acceptedInBatch = 0;
    for (const cap of v.captures) {
      if (job.count >= job.required) break;
      if (job.samples.includes(cap.sampleId)) continue;
      job.samples.push(cap.sampleId);
      job.count++;
      acceptedInBatch++;
    }
    const row = s.records.enrollments.find((r) => r.id === job.id)!;
    row.detail = job.count + " samples received";
    if (job.count >= job.required) {
      job.status = "processing";
      job.finish = Date.now() + 1000;
      row.status = "Processing";
    }
    return { data: { ...jobView(job), accepted_in_batch: acceptedInBatch, rejected_in_batch: 0 } };
  }
  if (method === "GET" && path.startsWith("enrollment/status/")) {
    guard(a, ["user"]);
    const job = s.jobs[rowId];
    ensure(job && job.userId === a.id, 404, "Enrollment unavailable.");
    if (job.status === "processing" && Date.now() >= job.finish) {
      job.status = job.fail ? "failed" : "completed";
      const row = s.records.enrollments.find((x) => x.id === job.id)!;
      row.status = job.fail ? "Failed" : "Completed";
      if (!job.fail) {
        const prior = s.records.templates.filter((x) => x.userId === a.id);
        prior.forEach((r) => (r.status = "Inactive"));
        const version = Math.max(0, ...prior.map((r) => r.version ?? 0)) + 1;
        s.records.templates.unshift({
          id: id("TPL"),
          name: a.name,
          userId: a.id,
          detail: "Template version " + version,
          version,
          status: "Active",
          created: stamp(),
        });
      }
      audit(s, "Enrollment " + job.status, a.name);
    }
    return { data: jobView(job) };
  }
  if (route === "POST identification") {
    guard(a, ["store"]);
    const v = z
      .object({
        deviceId: z.string(),
        capture: captureSchema,
        scenario: z
          .enum(["Matched", "Unknown", "Rejected", "Timeout"])
          .default("Unknown"),
      })
      .parse(body);
    const scanner = scoped(s.records, "devices", a).find(
      (x) => x.id === v.deviceId && x.status === "Active",
    );
    ensure(
      scanner &&
        s.records.stores.some(
          (x) => x.id === scanner.storeId && x.status === "Active",
        ),
      409,
      "Choose an active device at an active store.",
    );
    const logId = "ID-" + v.capture.sampleId;
    const previous = s.records.identifications.find((x) => x.id === logId);
    if (previous) {
      ensure(
        previous.storeId === scanner.storeId,
        409,
        "Request identifier already used.",
      );
      if (previous.status === "Timeout")
        throw new ApiError(408, "Scanner service timed out.");
      return { data: previous };
    }
    const targetUserId =
      (v as Record<string, unknown>).userId ||
      ((v.capture as unknown) as Record<string, unknown> | undefined)?.userId;
    const member = targetUserId
      ? s.records.users.find(
          (u) =>
            u.id === targetUserId &&
            u.status === "Active" &&
            s.records.templates.some(
              (t) => t.userId === u.id && t.status === "Active",
            ),
        )
      : v.scenario === "Matched"
        ? s.records.users.find(
            (u) =>
              u.status === "Active" &&
              s.records.templates.some(
                (t) => t.userId === u.id && t.status === "Active",
              ),
          )
        : null;
    const matched = v.scenario === "Matched" && Boolean(member);
    const outcome =
      v.scenario === "Matched" && !matched ? "Unknown" : v.scenario;
    const row: Item = {
      id: logId,
      name: matched
        ? member!.name
        : outcome === "Unknown"
          ? "Unknown user"
          : "Unresolved scan",
      userId: matched ? member!.id : undefined,
      detail: s.records.stores.find((x) => x.id === scanner.storeId)!.name,
      status: outcome,
      storeId: scanner.storeId,
      deviceId: scanner.id,
      score: matched ? 0.982 : undefined,
      execution_mode: "mock_simulated",
      created: stamp(),
    };
    s.records.identifications.unshift(row);
    audit(s, "Identification " + outcome.toLowerCase(), a.name);
    return outcome === "Timeout"
      ? {
          data: { message: "Scanner service timed out. Try a new scan." },
          status: 408,
        }
      : { data: row };
  }
  if (route === "GET wallet") {
    guard(a, ["user", "store", "admin"]);
    return {
      data: {
        id: "WLT-" + a.id,
        user_id: a.id,
        balance_paise: 100000,
        balance_rupees: 1000.0,
        currency: "INR",
        wallet_type: a.role === "store" ? "merchant" : "customer",
        status: "active",
        daily_spent_paise: 0,
        daily_limit_paise: 2500000,
      },
    };
  }
  if (route === "POST wallet/topups") {
    guard(a, ["user", "store", "admin"]);
    const v = z
      .object({ amount_paise: z.number().positive() })
      .parse(body);
    return {
      data: {
        id: "TX-" + crypto.randomUUID().slice(0, 8),
        transaction_type: "topup",
        amount_paise: v.amount_paise,
        amount_rupees: v.amount_paise / 100.0,
        description: `Mock demo funding (+₹${(v.amount_paise / 100).toFixed(2)})`,
        status: "completed",
        created_at: stamp(),
      },
    };
  }
  if (route === "GET wallet/transactions") {
    guard(a, ["user", "store", "admin"]);
    return {
      data: {
        balance_paise: 100000,
        balance_rupees: 1000.0,
        transactions: [
          {
            id: "TX-INIT-01",
            transaction_type: "topup",
            amount_paise: 100000,
            amount_rupees: 1000.0,
            description: "Initial demo funding (+₹1,000.00)",
            status: "completed",
            created_at: stamp(),
          },
        ],
      },
    };
  }
  if (route === "GET wallet/pending-approvals") {
    guard(a, ["user"]);
    return { data: [] };
  }
  if (route === "GET merchant/pos/catalog") {
    guard(a, ["store", "admin"]);
    return {
      data: [
        { sku: "DM-101", name: "Everyday Rice", subtitle: "5 kg bag", category: "Groceries", price_paise: 32000, symbol: "🌾" },
        { sku: "DM-102", name: "Sunflower Oil", subtitle: "1 litre", category: "Groceries", price_paise: 15000, symbol: "🫗" },
        { sku: "DM-103", name: "Tea Biscuits", subtitle: "Family pack", category: "Groceries", price_paise: 3000, symbol: "🍪" },
      ],
    };
  }
  if (route === "GET merchant/pos/invoices") {
    guard(a, ["store", "admin"]);
    return { data: [] };
  }
  if (route === "POST merchant/pos/invoices") {
    guard(a, ["store", "admin"]);
    const invId = "INV-" + crypto.randomUUID().slice(0, 8).toUpperCase();
    const sessId = "PAY-" + crypto.randomUUID().slice(0, 8).toUpperCase();
    return {
      data: {
        invoice: {
          id: invId,
          invoice_reference: "DM-MOCK-001",
          store_id: "STR-101",
          store_name: "Central Market",
          device_id: "DEV-101",
          merchant_user_id: a.id,
          payment_session_id: sessId,
          status: "CHECKOUT_ACTIVE",
          currency: "INR",
          subtotal_paise: 25000,
          total_paise: 25000,
          total_rupees: 250.0,
          line_items: [],
          created_at: stamp(),
        },
        payment_session: {
          id: sessId,
          store_id: "STR-101",
          device_id: "DEV-101",
          merchant_user_id: a.id,
          amount_paise: 25000,
          amount_rupees: 250.0,
          status: "AWAITING_SCAN",
          pos_invoice_id: invId,
          expires_at: new Date(Date.now() + 120000).toISOString(),
          created_at: stamp(),
        },
      },
    };
  }
  if (route === "POST merchant/payments") {
    guard(a, ["store", "admin"]);
    const v = z.object({ amount_paise: z.number().positive(), device_id: z.string() }).parse(body);
    const sessId = "PAY-" + crypto.randomUUID().slice(0, 8).toUpperCase();
    return {
      data: {
        id: sessId,
        store_id: "STR-101",
        device_id: v.device_id,
        merchant_user_id: a.id,
        amount_paise: v.amount_paise,
        amount_rupees: v.amount_paise / 100.0,
        status: "AWAITING_SCAN",
        expires_at: new Date(Date.now() + 120000).toISOString(),
        created_at: stamp(),
      },
    };
  }
  if (path.startsWith("merchant/payments/") && path.endsWith("/scan")) {
    guard(a, ["store", "admin"]);
    const sessId = path.split("/")[2];
    const capture = (body as Record<string, unknown> | undefined)?.capture as
      | Record<string, unknown>
      | undefined;
    const sampleId = String(capture?.sampleId || "").toLowerCase();
    const isUnknown = sampleId.includes("unknown") || sampleId.includes("fail") || !capture?.image;

    if (isUnknown) {
      return {
        data: {
          id: sessId,
          store_id: "STR-101",
          device_id: "DEV-101",
          merchant_user_id: a.id,
          amount_paise: 25000,
          amount_rupees: 250.0,
          status: "FAILED",
          failure_reason: "UNKNOWN_USER: Face not recognized or confidence below threshold",
          expires_at: new Date(Date.now() + 120000).toISOString(),
          created_at: stamp(),
        },
      };
    }

    const targetUserId = capture?.userId;
    const member = targetUserId
      ? s.records.users.find(
          (u) =>
            u.id === targetUserId &&
            u.status === "Active" &&
            s.records.templates.some((t) => t.userId === u.id && t.status === "Active"),
        )
      : null;

    if (!member || isUnknown) {
      return {
        data: {
          id: sessId,
          store_id: "STR-101",
          device_id: "DEV-101",
          merchant_user_id: a.id,
          amount_paise: 25000,
          amount_rupees: 250.0,
          status: "FAILED",
          failure_reason: "UNKNOWN_USER: Mock face scan did not match any enrolled identity.",
          execution_mode: "mock_simulated",
          expires_at: new Date(Date.now() + 120000).toISOString(),
          created_at: stamp(),
        },
      };
    }

    return {
      data: {
        id: sessId,
        store_id: "STR-101",
        store_name: "DemoMart POS",
        device_id: "DEV-101",
        merchant_user_id: a.id,
        customer_user_id: member.id,
        customer_name: member.name,
        amount_paise: 25000,
        amount_rupees: 250.0,
        status: "AWAITING_AUTHORIZATION",
        express_eligible: true,
        express_consent_required: false,
        express_challenge_type: "HEAD_NOD",
        express_challenge_prompt: "Nod your head gently down once to confirm this payment",
        express_challenge_nonce: "MOCK-EXPRESS-" + crypto.randomUUID().slice(0, 12),
        express_max_amount_paise: 200000,
        execution_mode: "mock_simulated",
        expires_at: new Date(Date.now() + 120000).toISOString(),
        created_at: stamp(),
      },
    };
  }
  if (path.startsWith("merchant/payments/") && path.endsWith("/express-consent")) {
    guard(a, ["store", "admin"]);
    const sessId = path.split("/")[2];
    const member = s.records.users.find((u) => u.status === "Active") || a;
    return {
      data: {
        id: sessId,
        store_id: "STR-101",
        store_name: "DemoMart POS",
        device_id: "DEV-101",
        merchant_user_id: a.id,
        customer_user_id: member.id,
        customer_name: member.name,
        amount_paise: 25000,
        amount_rupees: 250.0,
        status: "AWAITING_AUTHORIZATION",
        express_eligible: true,
        express_consent_required: false,
        express_challenge_type: "HEAD_NOD",
        express_challenge_prompt: "Nod your head gently down once to confirm this payment",
        express_challenge_nonce: "MOCK-EXPRESS-" + crypto.randomUUID().slice(0, 12),
        express_max_amount_paise: 200000,
        expires_at: new Date(Date.now() + 120000).toISOString(),
        created_at: stamp(),
      },
    };
  }
  if (path.startsWith("merchant/payments/") && (path.endsWith("/authorize") || path.endsWith("/express-authorize"))) {
    if (path.endsWith("/authorize")) {
      guard(a, ["user"]);
    } else {
      guard(a, ["store", "admin"]);
    }
    const sessId = path.split("/")[2];
    const receiptNum = "RCP-" + new Date().toISOString().slice(0, 10).replace(/-/g, "") + "-001";
    const customerId =
      ((body as Record<string, unknown> | undefined)?.customer_user_id as string) || a.id;
    const member = s.records.users.find((u) => u.id === customerId) || a;
    return {
      data: {
        id: sessId,
        store_id: "STR-101",
        device_id: "DEV-101",
        merchant_user_id: "USR-02",
        customer_user_id: member.id,
        customer_name: member.name,
        amount_paise: 25000,
        amount_rupees: 250.0,
        status: "SUCCEEDED",
        updated_customer_balance_paise: 75000,
        updated_customer_balance_rupees: 750.0,
        updated_merchant_balance_paise: 25000,
        updated_merchant_balance_rupees: 250.0,
        receipt: {
          id: "RCP-" + crypto.randomUUID().slice(0, 8).toUpperCase(),
          receipt_number: receiptNum,
          merchant_name: "Central Market",
          customer_name: member.name,
          amount_paise: 25000,
          amount_rupees: 250.0,
          timestamp: stamp(),
        },
        expires_at: new Date(Date.now() + 120000).toISOString(),
        created_at: stamp(),
      },
    };
  }
  if (path === "biometrics/express-preferences" && call.method === "PATCH") {
    guard(a, ["user"]);
    const rec = (body as { enabled?: boolean; max_amount_paise?: number } | undefined) || {};
    return {
      data: {
        express_checkout_enabled: Boolean(rec.enabled),
        express_max_amount_paise: rec.max_amount_paise ?? 200000,
        express_system_cap_paise: 200000,
        message: Boolean(rec.enabled) ? "FacePay Express enabled." : "FacePay Express disabled.",
      },
    };
  }
  if (path.startsWith("merchant/payments/") && path.endsWith("/cancel")) {
    guard(a, ["store", "admin"]);
    const sessId = path.split("/")[2];
    return {
      data: {
        id: sessId,
        store_id: "STR-101",
        device_id: "DEV-101",
        merchant_user_id: a.id,
        amount_paise: 25000,
        amount_rupees: 250.0,
        status: "CANCELLED",
        failure_reason: "Checkout session cancelled before authorization",
        expires_at: new Date(Date.now() + 120000).toISOString(),
        created_at: stamp(),
      },
    };
  }
  throw new ApiError(404, "Endpoint unavailable.");
}
function jobView(job: State["jobs"][string]) {
  return {
    id: job.id,
    status: job.status,
    count: job.count,
    required: job.required,
    message:
      job.status === "failed"
        ? "Processing rejected these samples. Start a new enrollment."
        : undefined,
  };
}
export function mockCall(call: Call) {
  return withMockState(
    () => hashPassword(demoPassword).then(blankState),
    (s) => dispatch(s, call),
    call.method !== "GET" || call.path.startsWith("enrollment/status/"),
  );
}
