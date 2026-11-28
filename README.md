# Online Course Template

> 🇮🇩 [Bahasa Indonesia](README.id.md) · 📖 Documentation site: [https://firmanhadi21.github.io/online-course-template](https://firmanhadi21.github.io/online-course-template/)

An open-source platform for running your own online courses: video lessons, quizzes, progress tracking, a paid
**Learning Pass** that unlocks exclusive courses, workshops and webinars, a blog, a creator dashboard and admin tools.
The interface ships in **Bahasa Indonesia and English**.

It started as the platform behind a real course site and was turned into a template so other teachers, trainers and
schools can run their own. MIT licensed.

## What you get

| For learners | For you (creator / admin) |
|---|---|
| Course catalogue, lessons with YouTube video, text and knowledge checks | Course, lesson and quiz editor with draft / publish |
| Module quizzes with passing scores | Free, exclusive and preview lessons per course or module |
| Progress saved to their account | Learning Pass checkout (Midtrans), promo code, manual grants |
| Learning Pass, workshops and webinars | Workshops and webinars with paid registration and reminders |
| Blog | Blog editor, course announcements by email, member messages |
| Optional Discord role for pass holders | User admin, Discord community admin |

Stack: pnpm workspace · TypeScript · React 19 + Vite + Tailwind (web) · Express 5 (API) · PostgreSQL + Drizzle ·
Clerk (sign-in) · OpenAPI-generated client · Midtrans, Resend, Discord as optional integrations.

## Make it yours in 3 steps

1. **Identity**: edit [`lib/site-config/site.config.ts`](lib/site-config/site.config.ts): name, owner, default
   language, hero text, tagline, contact email, footer links, Google Analytics ID, Learning Pass price and promo code,
   and which sections (blog, workshops, webinars, Learning Pass) are shown.
2. **Logo**: replace `artifacts/learnspace/public/logo.svg` and `favicon.svg`, then bump `logo.version` in the config.
3. **Keys**: copy [`.env.example`](.env.example) to `.env` (or Replit Secrets). Only the database and Clerk keys are
   required; payments, email and Discord switch on when their keys are present.

Interface text lives in `artifacts/learnspace/src/i18n/locales/{id,en}/` (web) and
`artifacts/api-server/src/lib/i18n.ts` (emails and API messages). The build fails if a key exists in one language but
not the other. Visitors switch language from the footer.

## Run it on Replit (easiest)

1. Import this repository into Replit (**Create Repl → Import from GitHub**).
2. Add a PostgreSQL database (Replit sets `DATABASE_URL`).
3. Create a Clerk application at [dashboard.clerk.com](https://dashboard.clerk.com) and add `CLERK_SECRET_KEY`,
   `CLERK_PUBLISHABLE_KEY` and `VITE_CLERK_PUBLISHABLE_KEY` in **Secrets**.
4. Set your email in `PLATFORM_ADMIN_EMAILS` and `LEARNING_CONTENT_ADMIN_EMAILS` (in `.replit` or Secrets).
5. In the Shell: `pnpm install && pnpm db:push && pnpm db:seed` (the seed adds one example course).
6. Press **Run**. Sign in with your admin email; **Creator** appears in the navbar.

For file downloads and uploaded lesson videos, open **Tools → App Storage** (it sets `PRIVATE_OBJECT_DIR`).

## Run it on your own computer

Needs Node.js 22+, pnpm 10+, and PostgreSQL 16 (or Docker).

```bash
pnpm install
cp .env.example .env            # fill in DATABASE_URL and the Clerk keys
# no local PostgreSQL? docker run -d --name courses-db -e POSTGRES_PASSWORD=postgres -e POSTGRES_DB=courses -p 5432:5432 postgres:16
pnpm db:push                     # create the tables
pnpm db:seed                     # optional: one example course
pnpm dev                         # web http://localhost:5173, API http://localhost:8080/api
```

Outside Replit, file uploads (course downloads, uploaded videos) answer "not available" because they use Replit App
Storage; lessons can still show YouTube videos and resource links. Emails go straight to Resend when `RESEND_API_KEY`
is set.

## Documentation

Step-by-step guides are in [`docs/`](docs/README.md): a [quick deployment tutorial](docs/01-quick-deploy.md),
configuration, creating courses, running the platform, integrations, languages, developer guide, deploying on your
own server, troubleshooting, and [video guides](docs/10-videos.md) recorded on sigro.id.

## Optional features

| Feature | Turn it on with | Without it |
|---|---|---|
| Payments (Midtrans, IDR) | `MIDTRANS_SERVER_KEY`, `MIDTRANS_IS_PRODUCTION`, and a public `LEARNING_PASS_PUBLIC_URL` (the notification URL is sent with each transaction) | Buy buttons read "Payments are not set up yet"; free courses and admin grants still work |
| Email (Resend) | `RESEND_FROM_EMAIL` + `RESEND_API_KEY` (or the Replit Resend connector) | No purchase confirmations, announcements or reminders |
| Invitation emails (SMTP) | `POSTALE_FROM_EMAIL`, `POSTALE_SMTP_USER`, `POSTALE_SMTP_PASSWORD` | Manual grants work, without an invitation email |
| Discord role for pass holders | `DISCORD_CLIENT_ID`, `DISCORD_CLIENT_SECRET`, `DISCORD_BOT_TOKEN`, `DISCORD_GUILD_ID`, `DISCORD_MEMBER_ROLE_ID`, `DISCORD_REDIRECT_URI` (https) | Community page says Discord isn't set up |
| Blog, workshops, webinars, Learning Pass pages | `site.sections` in the config | Links and sections hidden |

## Project layout

```
artifacts/learnspace/   web app (React): pages, components, i18n
artifacts/api-server/   API (Express): routes, payments, emails, background jobs
lib/site-config/        site.config.ts: your platform's identity
lib/db/                 database schema (Drizzle)
lib/api-spec/           openapi.yaml → generated client (lib/api-client-react) and validators (lib/api-zod)
scripts/                dev runner, seed, checks
e2e/                    Playwright end-to-end tests
```

After changing `lib/api-spec/openapi.yaml`, regenerate the client: `pnpm --filter @workspace/api-spec run codegen`.

## Checks

```bash
pnpm check        # typecheck + web tests + API tests (needs an empty PostgreSQL; see scripts/check-all.sh)
pnpm test:e2e     # browser tests (see e2e/README.md)
```

## Licence

MIT, see [LICENSE](LICENSE). The legal pages (`/kebijakan-privasi`, `/syarat-ketentuan`) are a starting template,
not legal advice: review them for your country before you take payments.
