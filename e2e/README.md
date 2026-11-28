# LearnSpace browser regression tests

These tests run against the existing LearnSpace and API workflows. They create
short-lived Clerk users and delete those Clerk users after the run. The API
also provisions local user and progress rows; those rows are intentionally
handled by a separate cleanup follow-up rather than being described as
automatically removed here.

```sh
E2E_BASE_URL="https://your-running-learnspace.example" pnpm test:e2e
```

`E2E_BASE_URL` defaults to `https://$REPLIT_DEV_DOMAIN` inside Replit.
`CLERK_SECRET_KEY` must be available as an environment secret. Browser traces,
screenshots, video, and the application-console attachment are retained for
failed runs. The test command provisions the pinned Playwright Chromium
runtime before executing the suite.
