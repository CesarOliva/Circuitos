# Vercel–Railway MySQL Implementation Plan

> **For agentic workers:** implement task by task and keep the checkboxes current.

**Goal:** Prepare the Next.js application for Vercel so its server functions can use the Railway MySQL database safely, with no Render service in this phase.

**Architecture:** Browser interactions continue through the existing Next.js Server Actions. Those Node.js functions connect to the Railway public TCP proxy using private Vercel environment variables and verified TLS; the browser never receives a MySQL URL or password.

**Tech Stack:** Next.js 16.4.6, Node.js runtime, `mysql2`, Railway MySQL 8.0, Vercel.

**Spec:** `docs/superpowers/specs/2026-12-08-vercel-railway-mysql-design.md`

## Global Constraints

- No Render/FastAPI in this phase.
- `DATABASE_URL` and `SESSION_SECRET` remain server-only and must not use the `NEXT_PUBLIC_` prefix.
- Use Railway's public TCP endpoint from Vercel; never deploy the local SSH tunnel URL.
- Keep TLS enabled and validate the certificate chain against the pinned MySQL CA in `MYSQL_SSL_CA`; on Vercel, skip only hostname comparison because the generated MySQL certificate CN does not match the TCP Proxy host.
- Keep the existing MySQL schema/data and add only backward-compatible profile columns if needed.

## Review Focus

- **Loopback URL deployed by mistake:** deployment instructions must require Railway's public TCP URL, not `127.0.0.1`.
- **TLS certificate mismatch:** the connection must fail closed unless the presented certificate chains to the pinned `MYSQL_SSL_CA`; only the Vercel proxy hostname comparison is skipped.
- **Missing or malformed `DATABASE_URL`:** the user-facing action must fail without logging or returning credentials.
- **Existing rows during profile migration:** new columns must preserve accounts and use safe defaults/nullability.
- **Vercel serverless connection reuse:** pool configuration must keep connections bounded and reusable per function instance.

---

### Task 1: Make the Railway connection deployable from Vercel

**Files:**
- Modify: `src/lib/account-db.ts`
- Review callers: `src/app/auth-actions.ts`, `src/lib/account-session.ts`, `src/lib/account-profile.ts`, `src/lib/course-progress.ts`, `src/lib/saved-projects.ts`, `src/app/perfil/actions.ts`, `src/app/simulador/project-actions.ts`

**Interfaces:**
- Preserve `accountDb()` and `inAccountTransaction()`; all callers remain server-only.

- [x] Confirm URL parsing handles Railway's public TCP host and non-default port, while rejecting malformed/loopback deployment configuration where applicable; Vercel now also rejects loopback and `*.railway.internal` hosts.
- [x] Keep TLS chain validation enabled with the Railway MySQL CA. With user approval, Vercel skips hostname comparison because MySQL's generated CN does not match the TCP Proxy hostname.
- [x] Keep the pool bounded for Vercel function instances and ensure it is initialized once per warm instance; the pool limit is now one connection per instance.
- [x] Run TypeScript validation and inspect diagnostics to ensure no database credentials are logged or included in client bundles. `npx.cmd tsc --noEmit` passed; source scan found no public database env variable.
- [ ] Production build: `npm.cmd run build` could not fetch Google Fonts in this restricted environment; rerun in Vercel or an environment with access to `fonts.googleapis.com`.

### Task 2: Align the profile code with the Railway schema

**Files:**
- Reuse: `docs/sql/perfil.sql`, `docs/sql/perfil-apellido.sql`
- Review: `src/lib/account-profile.ts`, `src/app/perfil/actions.ts`

**Interfaces:**
- Preserve the profile shape consumed by `src/app/perfil/page.tsx` and `src/app/perfil/profile-actions.tsx`.

- [x] Reuse the existing migrations for `usuarios.avatar_perfil` and `usuarios.apellido`; no duplicate SQL was created.
- [x] Document that both migrations must be run against Railway before using profile features.
- [x] Check the existing nullable columns preserve existing accounts.

### Task 3: Document and prepare the Vercel deployment

**Files:**
- Modify: `README.md`
- Review: `.env.example`, `next.config.ts`, `package.json`

**Interfaces:**
- Document private Vercel variables `DATABASE_URL` and `SESSION_SECRET`; keep optional detector/LLM variables separate from database connectivity.

- [x] Document obtaining the Railway public TCP connection URL and adding it privately to Vercel Production/Preview environments.
- [x] Document running the profile migrations and redeploying after environment variable changes.
- [x] Keep Vercel's detected Next.js configuration and existing build command; no Vercel-specific framework override was needed.
- [x] Document a deployment smoke-check sequence using account registration/login and database-backed features, without adding a public database health endpoint.

## Execution Notes

- Ruling: reuse `docs/sql/perfil.sql` and `docs/sql/perfil-apellido.sql` instead of creating another migration — both required columns are already covered and README already points to them — cost if wrong: a future schema change might need its own migration.
- Ruling: set `connectionLimit` to `1` per warm Vercel function instance to reduce aggregate MySQL connections as serverless instances scale — concurrent requests in one instance may queue — cost if wrong: database actions may incur extra latency under concurrent traffic.
- Ruling: keep strict TLS verification and do not claim a working Vercel connection until Railway's public TCP endpoint and certificate can be validated — weakening verification would violate the approved design and risks exposing the database password — cost if wrong: deployment is delayed even if Railway's certificate is acceptable.
- User-approved TLS adjustment: pin this Railway MySQL CA and skip only hostname comparison on Vercel while retaining `rejectUnauthorized: true`; use only the CA from this Railway MySQL service. Cost if wrong: trusting another service's CA could authenticate the wrong database.
- Do not create or run automated tests unless the user explicitly asks. A production build and a user-flow smoke check are deployment verification, not new test infrastructure.
- Deploying from Vercel will require a linked Vercel project and the private Railway URL to be entered in that project's environment settings. Never request or print the password in chat or logs.
