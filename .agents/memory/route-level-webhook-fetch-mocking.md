---
name: Route-level webhook fetch mocking
description: How to mock an outbound provider fetch (e.g. Midtrans status check) inside an HTTP route test without breaking the test's own request to the server under test.
---

Overriding `globalThis.fetch` to stub a server's outbound call to an external
provider also intercepts the test's own request to its local test server,
since both share the same global.

**Why:** A mock that only knows the provider's URL shape throws on every other
call, including the test's request to `withServer`'s local base URL.

**How to apply:** Capture the original `fetch` before overriding it, use that
original for calls to the local test server, and let the override handle only
the external provider's URL pattern (erroring loudly on anything else). Restore
the original afterward.
