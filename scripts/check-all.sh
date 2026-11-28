#!/bin/bash
# Run every check the template ships with: typecheck, front-end tests, API unit and route tests.
# Usage: pnpm check   (exit code 0 = all green)
#
# The API tests need an EMPTY, throw-away PostgreSQL database (they create and delete rows). Never point
# TEST_DATABASE_URL at your real database. Start one with Docker:
#   docker run -d --name course-test-db -e POSTGRES_PASSWORD=postgres -p 55432:5432 postgres:16
cd "$(dirname "$0")/.." || exit 1
# Deliberately NOT read from .env, so a real DATABASE_URL is never used for tests.
export DATABASE_URL="${TEST_DATABASE_URL:-postgresql://postgres:postgres@localhost:55432/postgres}"
# Placeholder keys: the tests never call Clerk, Midtrans or Resend for real.
export CLERK_SECRET_KEY=sk_test_placeholder
export CLERK_PUBLISHABLE_KEY=pk_test_ZXhhbXBsZS5jbGVyay5hY2NvdW50cy5kZXYk
export MIDTRANS_SERVER_KEY=test-server-key
export LEARNING_PASS_PUBLIC_URL=http://localhost:5000
fail=0
run() {
  printf '== %s\n' "$1"
  shift
  if "$@" >"${TMPDIR:-/tmp}/check-step.log" 2>&1; then echo "   ok"; else echo "   FAIL"; tail -25 "${TMPDIR:-/tmp}/check-step.log"; fail=1; fi
}
run typecheck pnpm run typecheck
run "database schema" pnpm --filter @workspace/db run push-force
run "learnspace tests" pnpm --filter @workspace/learnspace run test
for s in $(node -e 'const p=require("./artifacts/api-server/package.json");console.log(Object.keys(p.scripts).filter(k=>k.startsWith("test:")).join(" "))'); do
  run "api $s" pnpm --filter @workspace/api-server run "$s"
done
[ "$fail" = 0 ] && echo "ALL GREEN" || echo "SOME CHECKS FAILED"
exit $fail
