---
name: Clerk browser test tickets
description: Reliable programmatic Clerk sign-in behavior for saved browser regressions.
---

Consume Clerk backend sign-in tickets on a route that mounts Clerk’s sign-in
component. A ticket placed on a general public route can remain inert even
though Clerk has loaded successfully.

**Why:** A real-browser run left a valid ticket untouched on the public landing
page; the same ticket flow authenticated immediately through the mounted auth
route.

**How to apply:** For browser tests that create short-lived Clerk learners,
navigate the ticket through the app’s Clerk sign-in surface, then assert the
authenticated route and UI before exercising account-scoped behavior.