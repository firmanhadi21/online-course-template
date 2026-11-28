---
name: Resend email connector
description: How to send transactional email from server code via the Resend Replit connector, and its sandbox sending restriction.
---

- Add the Resend connector via `ProposeIntegration`/`addIntegration`, then send transactional email through the `@replit/connectors-sdk` proxy to Resend's `/emails` endpoint. Works from regular server code, not just the CodeExecution sandbox.
- **Why:** the connector's API key is restricted to send-only (calls to other Resend endpoints like `/domains` return an auth error), which is expected and fine for transactional email.
- The default `from: "onboarding@resend.dev"` sender can only deliver to the email address on the connected Resend account itself -- sending to any other recipient 403s until a real domain is verified at resend.com/domains and used in `from`.
- **How to apply:** never silently fall back to `onboarding@resend.dev` for real-recipient email -- that makes sending look configured while quietly dropping every send to an actual user. Require a `from` address (e.g. via `RESEND_FROM_EMAIL`) and throw a clear error when it's unset, so the failure is visible and (if the caller has retry logic) retried once a domain is verified, instead of treated as done.
- Domain DNS configuration still needs the project owner's DNS access. The app's send-only connector cannot list or create domains (`/domains` 401s), but a separately connected Resend MCP can create a domain and return its DNS records, then request verification after the owner adds them. Do not assume the MCP and app connector belong to the same Resend account; confirm the actual app send path before switching delivery. Ask for a sender address once the domain is verified; don't block unrelated work on it.
- To test the real send path without a live domain or network call: the connectors-sdk `proxy()` call is plain `fetch` under the hood (to `.../api/v2/proxy/<path>`), so overriding `globalThis.fetch` to intercept that URL suffix and return a mock `Response` exercises the true request shape (including `fromAddress()` reading env) without touching Resend or an injectable-notifier bypass.
- A verified domain is scoped to its Resend account. If the dashboard says Verified but `/emails` says the domain is unverified, the attached connector key belongs to a different account. Remove and re-add the API-key connector using a key from the account that owns the domain; the user's GitHub sign-in method does not link those accounts automatically.
- Hetzner treats a CNAME target without a trailing dot as relative and appends the zone name. Enter Resend's targets as fully qualified names ending in `.` and confirm the authoritative/public CNAME answers before retrying verification.
- Keep click tracking off for authentication invitations.
- **Why:** rewriting an invitation's one-time Clerk link through a tracker can expose or interfere with the ticket.
- **How to apply:** verify that the mail provider sends the original Clerk link directly when moving invitation delivery away from Clerk.
