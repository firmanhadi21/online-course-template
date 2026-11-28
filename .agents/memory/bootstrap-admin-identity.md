---
name: Bootstrap admin identity
description: Current verified identity and transaction-time authorization for admin account changes.
---

Bootstrap administrators are identified by a currently verified Clerk email matching the dedicated admin allowlist. A locally cached account email is not proof of present ownership and must not determine either admin access or whether an account is protected from changes. For migrated Clerk users, compare both the Clerk ID and its original external ID to the local account ID.

**Why:** A person can change or lose an email address while the app's stored email remains stale. Using that cached value can leave a former bootstrap account falsely protected, or fail to protect the actual current owner.

**How to apply:** When showing or changing admin accounts, resolve the allowlist against Clerk's current verified identities. Recheck the actor's active admin permission within the same serialized database transaction as the change; a route-level permission check can become stale while a write waits on a lock.