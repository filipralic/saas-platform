# SaaS Platform: Multi-tenant Full-stack Demo

[![CI/CD](https://github.com/filipralic/saas-platform/actions/workflows/ci-cd.yml/badge.svg)](https://github.com/filipralic/saas-platform/actions/workflows/ci-cd.yml)
![TypeScript](https://img.shields.io/badge/TypeScript-strict-3178C6?logo=typescript&logoColor=white)
![React](https://img.shields.io/badge/React-19-61DAFB?logo=react&logoColor=black)
![Fastify](https://img.shields.io/badge/Fastify-5-000000?logo=fastify&logoColor=white)
![PostgreSQL](https://img.shields.io/badge/PostgreSQL-RLS-4169E1?logo=postgresql&logoColor=white)
![License](https://img.shields.io/badge/license-MIT-blue)

**Taskly** is a project-management SaaS (think a tiny Linear/Asana) built to show how a production multi-tenant
product fits together: organizations as tenants, isolation enforced **in the database**, role-based permissions shared
between frontend and backend, a documented REST API, and a CI/CD pipeline that tests every layer before shipping
container images.

<table>
  <tr>
    <td><img src="docs/board-owner.png" alt="Board as an owner: full controls"></td>
    <td><img src="docs/board-viewer.png" alt="Same board as a viewer: read-only"></td>
  </tr>
  <tr>
    <td align="center"><sub>Same board as an <b>owner</b></sub></td>
    <td align="center"><sub>…and as a <b>viewer</b>: read-only, and the API returns 403 if you try anyway</sub></td>
  </tr>
</table>

| Topic                            | How it's demonstrated                                                                                                                                                                                                                                                                                                                                   |
| -------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Multi-tenant architecture**    | Shared database and schema with an `org_id` on every tenant-owned row, enforced by **PostgreSQL Row-Level Security** under an unprivileged DB role, with tenant context scoped per transaction. Composite foreign keys make cross-tenant references impossible. Per-tenant **plan limits**. Users can belong to several tenants and switch between them |
| **REST API**                     | Fastify 5 with resource-oriented routes under `/api/orgs/{slug}/…`, Zod validation, **OpenAPI 3 generated from the same schemas** (Swagger UI at `/api/docs`), **RFC 9457 problem+json** errors, keyset (cursor) pagination, filtering, correct status codes (201/204/400/401/402/403/404/409/415/422)                                                  |
| **Role-based permissions**       | Owner / admin / member / viewer, a permission matrix plus hierarchy rules (no demoting the owner, no granting above your own role, last-owner protection) and ownership rules (members delete only their own tasks). **One `can()` function, shared by API and UI**                                                                                     |
| **Frontend/backend integration** | npm-workspaces monorepo. `@saas/shared` holds the Zod schemas, TypeScript types and permission rules used by **both** sides. Typed API client, TanStack Query, the same validation in forms, a same-origin cookie session, and API errors turned into UX (e.g. a 402 becomes an upgrade prompt)                                                         |
| **CI/CD**                        | GitHub Actions: lint/format/typecheck → API tests on real Postgres → web tests → **Playwright E2E** → Docker build + smoke test → **publish images to GHCR** → **deploy hook** (main only). Dependabot                                                                                                                                                  |

**Stack:** React 19 · Vite · Tailwind CSS 4 · TanStack Query · React Router · Fastify 5 · Zod 4 · PostgreSQL 16 ·
`node-postgres` (raw SQL) · Vitest · Testing Library · Playwright · Docker · nginx · GitHub Actions

---

## Try it

```bash
npm install                       # also builds the shared package
createdb saas_dev                 # any PostgreSQL 15+
export DATABASE_URL=postgres://localhost:5432/saas_dev SESSION_SECRET=a-long-random-secret-of-32-chars-min
npm run db:migrate && npm run db:seed
npm run dev                       # API on :3000, web on http://localhost:5173 (proxied, same origin)
```

…or the whole production stack in Docker:

```bash
docker compose up --build -d && docker compose exec api node dist/db/seed.js
open http://localhost:8080        # API docs: http://localhost:8080/api/docs
```

The login page has **one-click demo accounts** (password `Password123!`):

| Account               | Acme Corp (Pro plan) | Globex Inc (Free plan)                                   |
| --------------------- | -------------------- | -------------------------------------------------------- |
| `owner@acme.test`     | owner                | none                                                     |
| `admin@acme.test`     | admin                | none                                                     |
| `member@acme.test`    | member               | none                                                     |
| `viewer@acme.test`    | viewer               | none                                                     |
| `owner@globex.test`   | none                 | owner                                                    |
| `sam@consultant.test` | member               | viewer ← switch tenants and watch the permissions change |

---

## Multi-tenancy: defense in depth

```mermaid
flowchart LR
  R[Request<br/>/api/orgs/acme/projects] --> S[Session cookie<br/>→ userId]
  S --> T["Resolve tenant<br/>org by slug JOIN membership(user)<br/>not a member → 404"]
  T --> C["BEGIN; set_config('app.current_org', id, true)"]
  C --> P["Permission check<br/>can(role, 'project:read') else 403"]
  P --> Q["Query: … WHERE org_id = $1<br/>(application filter)"]
  Q --> RLS[("PostgreSQL RLS<br/>USING org_id = app_current_org()<br/>(database filter)")]
```

Tenant isolation doesn't depend on every developer remembering a `WHERE` clause. There are four independent layers:

1. **Tenant resolution** ([`http/tenant.ts`](apps/api/src/http/tenant.ts)). The org is looked up by slug _joined
   with the caller's membership_. Non-members get **404, not 403**, so the API never confirms that another tenant
   exists.
2. **Application filters.** Every query also filters on `org_id`.
3. **Row-Level Security** ([`001_schema.sql`](apps/api/src/db/migrations/001_schema.sql)). Every pooled connection
   runs `SET ROLE saas_app`, an unprivileged role without `BYPASSRLS` (`FORCE ROW LEVEL SECURITY` even applies to
   the owner). Policies compare `org_id` against `app.current_org`, which is set with
   `set_config(…, true)`, i.e. **transaction-local**, so a pooled connection can never carry one tenant's context into
   the next request. With no context set, no rows match.
4. **Composite foreign keys.** `tasks(project_id, org_id) → projects(id, org_id)` and
   `tasks(org_id, assignee_id) → memberships(org_id, user_id)` make it _structurally impossible_ to attach a task to
   another tenant's project or assign it to someone outside the org.

The tests prove the database layer on its own: a query **without any `WHERE`** returns only the current tenant's
rows, a write into another tenant fails with `new row violates row-level security policy`, and the audit log is
append-only for the app role ([`tenant-isolation.test.ts`](apps/api/test/tenant-isolation.test.ts)).

One subtle consequence is documented in the code: you _can't_ check "is this org slug taken?" with a `SELECT`, because
RLS hides other tenants' orgs. The `UNIQUE` constraint is the only reliable check.

**Why shared-schema + RLS** rather than schema-per-tenant or database-per-tenant? It's the most operationally simple
model: one migration run, one connection pool, and cross-tenant analytics stay possible. RLS closes its main weakness,
which is that application bugs could leak data. The other models trade operational cost for stronger isolation or
noisy-neighbour control.

Other SaaS concerns covered:

- **Plans and limits.** Free (3 projects, 5 seats including pending invites) and Pro. Exceeding a limit returns
  **402 Payment Required**, which the UI turns into an upgrade prompt. Downgrading while over the limits returns 409.
- **Invitations.** Single-use tokens, hashed at rest. A token is bound to the invited email, expires, and embeds the
  org id so it can be resolved inside that tenant's RLS context without any cross-tenant lookup.
- **Audit log.** Administrative actions are written **in the same transaction** as the change, and the log is
  append-only.

## Role-based permissions

[`packages/shared/src/permissions.ts`](packages/shared/src/permissions.ts) is the single source of truth:

| Permission                                                    | owner | admin | member | viewer |
| ------------------------------------------------------------- | :---: | :---: | :----: | :----: |
| read org, members, projects, tasks                            |  ✅   |  ✅   |   ✅   |   ✅   |
| create projects · create/update tasks                         |  ✅   |  ✅   |   ✅   |        |
| update/delete projects · delete any task                      |  ✅   |  ✅   |        |        |
| invite/remove members · change roles · audit log · rename org |  ✅   |  ✅   |        |        |
| change plan (billing) · delete org                            |  ✅   |       |        |        |

Plus rules that a flat matrix can't express: you can't act on someone ranked above you, can't grant a role above your
own, only owners manage owners, the last owner can't leave or be demoted, and members can delete **their own** tasks.

The **API enforces** these rules (`withTenant(db, req, 'project:delete', …)`) and the **UI uses the very same
functions** to decide what to render (`<Can permission="project:delete">`, the role options in dropdowns). A
table-driven test runs every action as every role and asserts the HTTP status
([`rbac.test.ts`](apps/api/test/rbac.test.ts)), and E2E tests confirm a viewer gets a 403 even when calling the API
directly from the browser.

## REST API

Interactive docs at **`/api/docs`**. The OpenAPI document is generated from the Zod schemas, so it can't drift from
the implementation.

```
POST   /api/auth/signup | /auth/login | /auth/logout      GET /api/me
POST   /api/orgs                                          GET|PATCH|DELETE /api/orgs/{slug}     PUT /api/orgs/{slug}/plan
GET    /api/orgs/{slug}/members                           PATCH|DELETE /api/orgs/{slug}/members/{userId}
GET|POST /api/orgs/{slug}/invitations                     DELETE /api/orgs/{slug}/invitations/{id}   POST /api/invitations/accept
GET|POST /api/orgs/{slug}/projects                        GET|PATCH|DELETE /api/orgs/{slug}/projects/{projectId}
GET|POST /api/orgs/{slug}/projects/{projectId}/tasks      PATCH|DELETE /api/orgs/{slug}/tasks/{taskId}
GET    /api/orgs/{slug}/audit-log
```

- **Errors** are RFC 9457 `application/problem+json`, with field-level `errors[]` for validation failures. Postgres
  constraint violations are mapped to 409/422 without leaking internals.
- **Pagination** is keyset on `(created_at, id)` with an opaque `nextCursor`. It stays stable while data changes and
  is fast at any depth. Tasks support `status`, `assigneeId` and `q` filters.
- **Responses are serialized through their schemas**, so a field that isn't in the contract (like a password hash)
  can't be returned by accident.
- **Auth** uses a signed session in an **httpOnly, SameSite=Lax** cookie, so JavaScript can't read it. For CSRF,
  every state-changing request must be `application/json` (otherwise **415**). Browsers can't send cross-site JSON
  without a CORS preflight, which is never granted. There's rate limiting on credential endpoints and constant-time
  responses for unknown emails.

## Frontend/backend integration

```
packages/shared   Zod schemas · TypeScript types · permission matrix · plan limits   ← imported by both
apps/api          Fastify REST API (validates & documents with the shared schemas)
apps/web          React SPA (types its client, validates forms, gates UI with the shared rules)
```

- A typed client ([`lib/api.ts`](apps/web/src/lib/api.ts)) in which every request and response type comes from
  `@saas/shared`. API problems become `ApiError`s carrying `status` and `detail`.
- Forms validate with the **same Zod schema** the server uses, so client and server errors always agree.
- Same origin everywhere: Vite proxies `/api` in development and nginx does in production. Cookies stay first-party
  and no CORS is needed.
- API outcomes drive the UX: 404 shows "not found or not a member", 402 shows an upgrade link for owners or "ask an
  owner" for everyone else, and 403 shows the server's explanation.

## Testing

| Layer      | Tool                                             | What it proves                                                                                                                                                                                                                     |
| ---------- | ------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Shared     | Vitest                                           | The full permission matrix as a table, role nesting, hierarchy and ownership rules                                                                                                                                                 |
| API        | Vitest + Fastify `inject` on **real PostgreSQL** | Tenant isolation at the API **and** RLS level, every endpoint × every role, invitations, plan limits, cursor pagination, validation, CSRF guard, audit log, OpenAPI                                                                |
| Web        | Vitest + Testing Library                         | Pages adapt to the role. A 402 becomes an upgrade prompt. The role dropdowns follow the shared hierarchy                                                                                                                           |
| E2E        | Playwright                                       | Real browser against API + DB: board workflow, viewer read-only and API 403, member deleting own tasks only, **tenant switching**, cross-tenant 404, plan limit then upgrade, **full invitation flow** across two browser contexts |
| Deployment | `scripts/smoke.sh`                               | The Docker stack through nginx: SPA, deep links, auth, isolation, RBAC, CSRF                                                                                                                                                       |

```bash
npm test               # shared + api + web (API tests need PostgreSQL: TEST_DATABASE_URL, default localhost/saas_test)
npm run e2e            # Playwright: boots a fresh seeded database, the API and the web app
```

## CI/CD

```mermaid
flowchart LR
  Q[quality<br/>lint · format · typecheck] --> D[docker<br/>compose up · smoke]
  A[test-api<br/>Postgres service] --> E[e2e<br/>Playwright]
  W[test-web<br/>+ build] --> E
  Q & A & W & E & D --> P[publish<br/>GHCR images<br/>:sha + :latest]
  P --> X[deploy<br/>webhook · environment]
```

Every pull request runs the full pipeline. On `main`, the images are built with layer caching, tagged with the commit
SHA, pushed to **GitHub Container Registry**, and the `deploy` job (GitHub environment `production`) calls
`DEPLOY_HOOK_URL` when that secret is set. That works with Render, Railway, Coolify or a VPS script. Without it, the
pipeline stops at a tested, published image.

## Project structure

```
apps/api/src
  db/          migrations (schema + RLS policies) · pool (SET ROLE) · Database.transaction (tenant context) · seed
  http/        tenant resolution · session & CSRF · problem+json · cursor pagination
  modules/     auth · orgs · members · invitations · projects · tasks · audit (one Fastify plugin each)
apps/web/src
  lib/         typed API client · session & permission hooks
  components/  layout (org switcher, permission-aware nav) · UI primitives (<Can>, RoleBadge…)
  pages/       auth · onboarding · projects · board · members & invitations · audit log · settings & billing
packages/shared/src   schemas · permissions · plans
e2e/          Playwright specs + fresh-database API bootstrap
```

## License

MIT
