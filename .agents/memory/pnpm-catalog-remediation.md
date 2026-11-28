---
name: pnpm catalog remediation
description: Catalog resolution and release-age pitfalls during dependency security updates.
---

Explicitly include catalog-owned packages when issuing targeted dependency updates,
then check the resolved lockfile versions and run the dependency audit. Editing a
catalog range alone is not proof that pnpm installed a matching patched release.

**Why:** A targeted recursive update retained an old catalog resolution even after
recording a newer catalog range in the lockfile. A subsequent update explicitly
naming the catalog dependency corrected it.

**How to apply:** During security remediation, inspect actual resolved versions,
not just manifest ranges. Keep the release-age defense enabled; if the newest
release is too young, use the newest mature compatible release instead. pnpm may
also reorder the workspace YAML and remove comments, so preserve security-policy
explanations after dependency updates.
