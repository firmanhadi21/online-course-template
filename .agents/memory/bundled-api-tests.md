---
name: Bundled API tests
description: API integration tests bundled with esbuild must avoid development logger transports.
---

Bundled API integration tests should run with `NODE_ENV=production` so the development
Pino pretty transport does not try to start a worker relative to the source tree.

**Why:** The bundled test has no matching `lib/worker.js` path, causing asynchronous
worker errors after otherwise successful HTTP assertions.

**How to apply:** Set `NODE_ENV=production` for both the esbuild command and Node test
process when a test imports the Express app or its logger.