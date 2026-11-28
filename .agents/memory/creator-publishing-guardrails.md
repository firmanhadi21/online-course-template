---
name: Creator publishing guardrails
description: Durable security and content-integrity rules for the creator workspace.
---

Creator publishing must use an explicit allowlist plus a verified Clerk identity. Email-based access should check the live Clerk user record and require `verification.status === "verified"`; user-ID allowlisting remains a supported fallback.

**Why:** A creator workspace exposes a trusted write path into content rendered for every learner, so both authorization freshness and content safety matter.

Clerk user IDs are case-sensitive when passed back to Clerk APIs. Preserve the original session user ID for SDK lookups; lowercase only a separate copy used for case-insensitive allowlist comparison.

**How to apply:** Keep creator routes behind authentication and the allowlist. Canonicalize lesson HTML before validating publish readiness, and keep client-side sanitization as defense in depth. Validate nested module IDs, lesson slugs, question IDs, and answer indexes before saving.