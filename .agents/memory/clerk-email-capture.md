---
name: Capturing a verified email at Clerk account provisioning
description: Why the local users table needs a real email address populated from Clerk, not just a Clerk user id, and how to get it safely.
---

- Authenticating with Clerk gives you a Clerk user id, not automatically an email address on your own `users` row -- anything that needs to contact the user later (transactional email, notifications) will silently have nothing to send to unless the email is captured and stored at provisioning time.
- **Why:** a local user record populated only with an id looks complete but breaks any downstream feature that assumes `email` is present, often invisibly (e.g. an outbox that treats "no email on file" as if there's nothing to do).
- **How to apply:** when provisioning or backfilling a local user from Clerk, fetch the Clerk user and pick their verified primary email address, falling back to any other verified address -- never an unverified one. Make the Clerk lookup best-effort (swallow its errors) so a Clerk API hiccup never blocks login; only skip populating the email in that case, don't fail the request.
