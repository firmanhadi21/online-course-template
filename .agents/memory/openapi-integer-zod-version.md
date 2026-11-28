---
name: OpenAPI integer fields vs installed zod version
description: Decision on how to declare integer fields in this project's OpenAPI spec.
---

Declare integer OpenAPI fields as `type: number` with `multipleOf: 1`, not
`type: integer`.

**Why:** With the zod version pinned in this project, the generated client
for `type: integer` throws at import/runtime; `number` + `multipleOf: 1`
generates a working schema with the same validation effect.

**How to apply:** Use this form for any new integer field in
lib/api-spec/openapi.yaml. If the project's zod version is upgraded, re-check
whether `type: integer` works before assuming this workaround is still
required.
