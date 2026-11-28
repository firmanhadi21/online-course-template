---
name: New-course announcement policy
description: User-requested email behavior for newly published courses.
---

The user requested: “if there is a new course publish, send an email to existing users.”

**Why:** The user asked for automatic announcements to the existing audience.

**How to apply:** Announce a course's first publication to accounts already present at that point, respecting their course-update preference. Do not resend for course edits or republishing, or send retroactive announcements for the old catalog. Delivery must be durable and retriable without blocking publication; development testing must not send bulk emails to real users.

Prefer blocking an uncertain announcement over risking a duplicate. Old attempts without a trustworthy first-dispatch time require investigation, not a fresh idempotency key or a reset.

**Why:** Provider idempotency is time-limited, so a stable key alone does not make retries indefinitely safe. The administrator overview explicitly prioritizes no duplicate announcements over automatic recovery of every failure.

**How to apply:** Retain the original dispatch deadline across retries, including worker crashes. Never extend it just because an administrator clicks retry. Keep sent and suppressed deliveries terminal and recheck current preferences before a permitted attempt.