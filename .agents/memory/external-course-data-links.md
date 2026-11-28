---
name: External course data links
description: The privacy and storage boundary between uploaded course resources and externally hosted data links.
---

Course access gates when learners can discover external resource links, but the platform cannot enforce permissions at the linked destination. A learner can share a discovered URL independently of their course access.

**Why:** A link to Google Drive or another host is not equivalent to a privately stored upload. Treating it as protected app storage would falsely promise access control and could cause cleanup to delete or handle the wrong object.

**How to apply:** Clearly explain the destination's sharing settings to creators. Validate HTTPS links, display them as external navigation, and exclude them from upload completion, download streaming, and private-object deletion/cleanup.

Dataset links must be visible at the beginning of each course and remain easy to find after starting or resuming lessons.

**Why:** The user reported that learners could see datasets before starting but could no longer find them once inside the course.

**How to apply:** Keep course materials accessible from the lesson reader, not only from the pre-start overview, while preserving course access restrictions.