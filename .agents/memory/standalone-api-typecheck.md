---
name: Standalone API typecheck
description: API typecheck must build referenced workspace declarations before checking server sources.
---

Run the API server typecheck through its dependency build step before checking server sources; direct TypeScript checks can otherwise read stale or missing project-reference declarations.

**Why:** The API server references generated workspace packages, whose declaration output is ignored and may not exist or reflect the current source in a fresh or partially built workspace.

**How to apply:** Keep the API package's typecheck command responsible for building its referenced libraries, then run the server check with no emit.