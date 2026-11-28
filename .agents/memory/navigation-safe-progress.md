---
name: Navigation-safe learner progress
description: Rules for durable local progress and assessment achievements during route changes and retries.
---

Persist learner-progress mutations synchronously before navigation, and treat a passed required assessment as an earned achievement that later practice attempts cannot revoke.

**Why:** React may defer state-updater functions and effects until after a route change unmounts the reader, which can lose a final completion update. A failed voluntary retry should record the latest score without removing an already unlocked milestone.

**How to apply:** Keep an immediately updated progress reference, write the next state to storage before changing routes, and store latest-attempt results separately from the achieved pass and best score.