---
name: App Storage environment sharing
description: Shared development/production buckets and protecting an existing default bucket during setup.
---

App Storage buckets belong to a Replit App and are shared between its development and published environments. Files uploaded in development do not need a second upload for production when the published app uses that bucket.

**Why:** A documentation search summary incorrectly claimed the environments had separate buckets, while the official App Storage page explicitly says the same App shares data between them. Provisioning storage can also replace the workspace's default bucket setting even if an older default bucket contains unrelated objects.

**How to apply:** Before provisioning, check whether an existing default bucket holds data. If setup creates a new bucket for a feature, preserve the old default when necessary and use the configured private storage path for the new objects. Verify that storage configuration is available to the production environment without exposing secret values.