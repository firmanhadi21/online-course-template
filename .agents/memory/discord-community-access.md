---
name: Discord community access
description: Learning Pass community choice and access boundaries
---

The Learning Pass community is the Discord server named by `DISCORD_GUILD_ID`. Synchronize the dedicated Learning Pass role (`DISCORD_MEMBER_ROLE_ID`) with active membership rather than providing invite-only access.

**Why:** An active chat community with access that follows Learning Pass status, instead of one-off invites that never expire.

**How to apply:** Keep Clerk as the product login and link each learner's own Discord identity separately. Only manage the dedicated membership role; preserve unrelated roles and public channels. The owner's Replit Discord connection cannot act as learner authentication or manage bot roles.

Only the published application's entitlement data may drive live Discord membership changes. Development must not grant or remove roles.

**Why:** Development and production use the same external Discord server, but their member records are independent. A development sweep could otherwise remove access from real paying members.

**How to apply:** Use fake provider requests for mutation tests. Read-only bot setup checks are safe in development. Keep account unlinking pending until external role removal is confirmed; losing the link before cleanup would lose the identity needed to revoke access.

Use the existing API background checker on a Reserved VM for checks independent of visitor traffic, rather than creating a duplicate worker.

**Why:** The user approved preparing Reserved VM settings, with costs to be reviewed before publishing. Autoscale may sleep; an in-process timer does not prevent that.

**How to apply:** The deployment type must be selected by the user in Publishing settings. Do not publish or activate hosting charges on their behalf. Keep development role mutations disabled.
