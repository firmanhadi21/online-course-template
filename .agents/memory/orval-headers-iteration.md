---
name: Orval Headers iteration
description: TypeScript library requirement introduced by newer Orval-generated React Query clients.
---

The React API-client TypeScript project must include `dom.iterable` alongside `dom` in its compiler libraries.

**Why:** Newer Orval output normalizes request headers through `Headers.entries()`. The method is typed by `DOM.Iterable`, so codegen succeeds but the library build fails without that compiler library.

**How to apply:** Preserve the iterable DOM library when changing TypeScript configuration or upgrading code-generation dependencies, and validate by running the full API-spec codegen command.