---
name: Module preview access boundary
description: Keeping free and exclusive course previews consistent across lesson and video delivery
---

One public preview lesson per module of a published free or exclusive course is an authorization rule, not merely a UI choice. The public syllabus, lesson-preview endpoints, and video GET/HEAD requests must all agree on the same selection. Signed-in learners may access the rest of a published free course; full exclusive access requires a Learning Pass or creator authorization. Video responses must not be stored in shared caches.

**Why:** An MP4 stream can bypass a restricted lesson-preview response if its route independently allows other lessons. Treating any signed-in user as fully authorized would leak exclusive videos to learners without a pass. A shared cache could also serve an authenticated full-lesson video to an anonymous visitor.

**How to apply:** When preview selection or video delivery changes, verify both GET and HEAD for selected and unselected lessons as an anonymous caller and as a signed-in learner without a pass. Keep full-lesson responses private, and retain a default selection for older modules that have no editorial choice stored.