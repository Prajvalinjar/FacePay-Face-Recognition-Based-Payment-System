# Hosted build

The normal installation uses Next.js on Node. The optional Worker target compiles the same App Router pages and route handlers using Vinext. The build produces a self-contained Worker entry at `dist/server/index.js`, browser assets in `dist/client`, and the migration metadata needed to provision the database.

```sh
npm ci
npm run build:site
```

The private preview uses mock mode by default. Its fixtures, session hashes and workflow metadata are persisted in a D1 database bound as `DB`. The local Next.js mock uses SQLite. Both storage adapters implement the same versioned write operation. Conflicting updates reload the latest snapshot before retrying. The hosted mock stores the state as compressed JSON and is intended for an academic demo. Raw images are excluded by the application service before persistence.

To build an integrated Worker, set the build environment variable `PALMPASS_MODE=fastapi`. Configure `FASTAPI_BASE_URL` as a server-side runtime variable at the hosting provider, reachable from the Worker. The compiled mode is explicit. A private LAN address works for a locally running Next.js process on that LAN. A remote Worker needs a reachable HTTPS backend. The mock database and the real backend are separate environments.

## Database migrations

The migration in `drizzle/` declares the mock snapshot table. Sites applies it on deployment. After a schema edit in `hosting/schema.ts`, run `npm run db:generate`, inspect the generated SQL and commit the migration plus Drizzle metadata. Use a new migration for changes to a deployed schema.

The browser has no D1 binding or direct database access. Server-side session validation and application role authorization are still required inside the private site.

After building the mock Worker, run `npm run test:site` to execute the bundled ES module inside workerd with its own temporary D1 database. The test covers rendering, authorization, logout invalidation and concurrent administrative edits. It does not use the hosted database.
