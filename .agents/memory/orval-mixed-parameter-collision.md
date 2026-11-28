---
name: Orval mixed parameter collision
description: Why combining path and query parameters in one OpenAPI operation can break generated exports
---

An OpenAPI operation with both path and query parameters can generate two `Get...Params` exports in the API Zod barrel: one from the operation's Zod validation and one from its generated TypeScript types. Orval succeeds, but the chained TypeScript check fails with TS2308.

**Why:** The generator derives the same name for the two parameter groups when they share an operation ID. This is an output naming collision, not an invalid API contract.

**How to apply:** When a parameterized alternative to an existing path is needed, consider a separate operation with its own path and operation ID. Keep the old path for compatibility. After changing the spec, run codegen through its typecheck step and inspect any generated-name collision before editing generated files.