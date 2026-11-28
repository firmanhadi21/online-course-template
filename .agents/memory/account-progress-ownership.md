---
name: Account progress ownership
description: Ownership and merge rules for moving anonymous learner progress into signed-in accounts.
---

Claim shared anonymous progress into the signing-in account’s scoped local storage and clear the shared copy before attempting network sync. Assessment passes and best scores remain monotonic during merges.

**Why:** The first sync can fail offline. Leaving the shared copy in place until the server responds can transfer one learner’s progress into the next account that signs in on the same browser.

**How to apply:** Any future progress migration or account-switch flow must establish local account ownership before asynchronous work, while using timestamps for mutable location/completion state and monotonic rules for earned achievements.