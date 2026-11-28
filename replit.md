# Course Platform Template

An online-course platform (courses, quizzes, Learning Pass, workshops, webinars, blog, creator and admin tools) with an
Indonesian and English interface. See README.md for setup.

## Run & Operate

- Run button: starts the API (`artifacts/api-server`, port 8080, path /api) and the web app (`artifacts/learnspace`)
- `pnpm db:push` — create/update tables · `pnpm db:seed` — add the example course
- `pnpm run typecheck` — full typecheck · `pnpm check` — typecheck + all tests (needs an empty PostgreSQL)
- `pnpm --filter @workspace/api-spec run codegen` — regenerate API hooks and Zod schemas after editing openapi.yaml
- Required env: `DATABASE_URL`, `CLERK_SECRET_KEY`, `CLERK_PUBLISHABLE_KEY`, `VITE_CLERK_PUBLISHABLE_KEY`; optional
  features in `.env.example`

## Stack

- pnpm workspaces, Node.js 24, TypeScript 5.9
- API: Express 5 · DB: PostgreSQL + Drizzle ORM · Validation: Zod (`zod/v4`), `drizzle-zod`
- API codegen: Orval (from `lib/api-spec/openapi.yaml`) · Build: esbuild (CJS bundle)
- Authentication: Clerk with cookie-based web sessions and just-in-time local user provisioning

## Where things live

- Platform identity (name, logo, languages, prices, sections): `lib/site-config/site.config.ts`
- Web UI text: `artifacts/learnspace/src/i18n/locales/{id,en}/*.ts` — use `t("ns.key")` from `@/i18n`; never hard-code
  visible text. Indonesian is the reference; English must have the same keys (typecheck enforces it).
- Email and API message text: `artifacts/api-server/src/lib/i18n.ts`
- DB schema: `lib/db/src/schema/` · API contract: `lib/api-spec/openapi.yaml`
- Engineering notes from building the original site: `.agents/memory/`

## Architecture decisions

- **Clerk local-user bridge:** Managed Clerk setup provisions
  `sessionClaims.userId` as a local identity bridge. It is the original subject
  stored in Clerk `externalId` for migrated accounts, and the Clerk-native ID
  for new accounts. API middleware resolves this claim before the native Clerk
  ID so existing learner progress remains attached to its original local row.
  The server must never send this bridge ID to Clerk APIs.
- **Optional integrations:** Midtrans, Resend, SMTP invitations and Discord are each off until their env vars are set;
  routes answer 503 with a clear message instead of failing.

## User preferences

_Populate as you build — explicit instructions from the platform owner worth remembering across sessions._

## Gotchas

- Run bundled API tests in production mode (`NODE_ENV=production`); see `.agents/memory/bundled-api-tests.md`.
- Bump `site.logo.version` whenever the logo file changes, or browsers keep the old one.

## Pointers

- See the `pnpm-workspace` skill for workspace structure, TypeScript setup, and package details
