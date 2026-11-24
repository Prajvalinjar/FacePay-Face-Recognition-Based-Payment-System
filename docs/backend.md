# FastAPI integration

The repository contains runnable frontend code and a local mock. No backend source, OpenAPI schema, hardware SDK or real capture endpoint was supplied. The following contracts are **proposed**. Reconcile them against the backend's OpenAPI document before accepting integrated behavior.

## Transport and sessions

Set `PALMPASS_MODE=fastapi` and `FASTAPI_BASE_URL` on the Next.js server. The browser uses same-origin `/api/<route>`. A fixed allowlist accepts routes, rejects cross-origin browser writes and requires JSON for mutations. The gateway forwards the PalmPass cookie and JSON payload to the configured server. It uses a 15-second upstream timeout. Set the FastAPI timeout consistently or use a job protocol for longer hardware operations.

FastAPI issues `Set-Cookie: palmpass_session=<opaque-or-signed-value>; HttpOnly; Secure; SameSite=Lax; Path=/` on login. The gateway translates that cookie to the application origin. The backend owns expiration, revocation and rotation. It must verify the session, role, ownership, consent, device and eligible template on every protected request. Store JWTs in this HttpOnly session mechanism if the implementation follows SRS §5.3. Apply the SRS password hashing and template protection controls on the real backend. The local simulator uses salted PBKDF2, hashed session handles and one-hour sessions.

All successful responses are JSON objects, except the scanner list. Use UTC ISO timestamps with timezone. Use `{ "message": "Operator-readable explanation" }` for errors. Return 401 for expired credentials, 403 for insufficient authorization, 404 for missing/inaccessible objects, 409 for conflicting state, 422 for unsuitable samples or invalid input, and 408/504 for timeouts. A disconnected service produces a retryable error. An ambiguous network retry must reuse its sample ID.

## Account and workspace endpoints

| Method and path                                          | Request / response                                                                                                               |
| -------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| POST /auth/register                                      | `{name,email,password,phone,role:"user" or "store"}` → `{pending:boolean}`. Store-owner registration requires approval.          |
| POST /auth/login                                         | `{email,password}` → Person and a session cookie.                                                                                |
| GET /auth/session                                        | Cookie → Person, including current account status checks server-side.                                                            |
| POST /auth/logout                                        | `{}` → acknowledgement and expired cookie. Revoke the server session.                                                            |
| POST /auth/forgot                                        | `{email}` → `{}`. Deliver a time-limited, single-use link through the verified account channel.                                  |
| POST /auth/reset                                         | `{token,password}` → acknowledgement. Revoke active sessions and prior recovery links.                                           |
| PATCH /profile                                           | `{name,phone}` → updated Person.                                                                                                 |
| GET /dashboard?days=7                                    | Role-scoped Dashboard, defined in src/types and validated in src/lib/api/protocol.ts. The other supported period is 30 days.     |
| GET /settings, PATCH /settings                           | Administrator workspace preferences `{workspace,pageSize}`.                                                                      |
| GET /records/{resource}                                  | Supports `q,status,sort,page,size`. Return `{items,total,page,pages}`, with 1-based pages. Sort values are newest, oldest, name. |
| POST /records/{resource}, PATCH /records/{resource}/{id} | Create or update a mutable record. Return its full Item. Logs and enrollment evidence are read-only in the UI.                   |

Person has `id,name,email,phone,role` plus optional workspace display name. Role values are `user`, `store`, and `admin`. The directory resource names and row metadata are defined in `src/types/index.ts`. Each row includes `id,name,detail,status,created`. Devices include storeId. Stores include the owner userId. Templates include userId and version. Expose template metadata only. Never serialize template bytes, password hashes, session tokens or other private backend fields in response bodies.

## Enrollment and identification

| Method and path             | Contract                                                                                                                                                                                                      |
| --------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| GET /scanners               | Authorized NIR hardware list `[{id,name,ready,message}]`. For store use, id matches the registered device ID. Enrollment may expose separately provisioned stations.                                          |
| POST /scanners/{id}/capture | `{}` → `{source:"nir-device",sampleId:"<UUID>",captureId:"<opaque reference>"}`. Reject a capture failing hardware, palm visibility or quality checks. Bind the reference to session, scanner and expiration. |
| POST /enrollment/start      | `{consent:true}` → Job. The backend chooses the required sample count. Record consent and bind the job to the signed-in user.                                                                                 |
| POST /enrollment/capture    | `{id:"<job>",capture:Capture}` → updated Job. Deduplicate sampleId. Increment only after acceptance. A 422 leaves the UI on review with Retake available.                                                     |
| GET /enrollment/status/{id} | Job with status capturing, processing, completed or failed. Optional message supplies an actionable failure explanation.                                                                                      |
| POST /identification        | `{deviceId,capture:Capture}` → identification Item. Log exactly once per sampleId, including unknown or rejected results. Include storeId, deviceId and capture time.                                         |

Example enrollment response:

```json
{ "id": "ENR-example", "required": 3, "count": 2, "status": "capturing" }
```

Example unknown identification:

```json
{
  "id": "ID-example",
  "name": "Unknown user",
  "detail": "Central Market",
  "status": "Unknown",
  "created": "2026-10-09T12:10:20Z",
  "deviceId": "DEV-101",
  "storeId": "STR-101",
  "userId": null
}
```

A matched response must include a nonempty userId. A rejected or unknown response must omit identity or return null. The browser displays the service's status. Matching thresholds, ROI extraction, enhancement, liveness, model inference and template persistence belong to the trusted service. Score metadata is optional. Never send candidate identities or client-selected test outcomes to a production matcher.

Development browser frames use `{source:"browser-rgb",sampleId,image:"data:image/jpeg;base64,…"}`. Accept these only where the backend has explicitly enabled development capture. Reject RGB samples when NIR evidence is required. The browser holds the current frame in memory and releases it after submission. Define actual retention, consent, encryption, rate limiting, verification and operational logging policies before collecting real biometrics.

## Simulator-only behavior

The mock supports `POST /auth/demo`, the read-only overview endpoint, a simulated reset email, `source:"fixture"`, and explicit outcome controls. Its enrollment job completes on status polling. It stores counters, sample IDs, jobs and fictional template metadata. It does not analyze identity or retain images. The integrated gateway rejects fixture/outcome requests and suppresses simulated reset delivery. No automatic fallback to mock data occurs after network or hardware failure.

## Integration acceptance

Verify registration, password delivery and expiry with test identities. Check ownership boundaries using two stores. Verify disconnection, unsuitable frames, resubmission with the same sample ID, timeouts, matched and unknown responses on actual devices. Record real dataset results separately for SRS acceptance criterion 14. The mock suite validates frontend transitions and contracts only.
