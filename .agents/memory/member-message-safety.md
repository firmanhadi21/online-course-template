---
name: Learning Pass member message safety
description: Audience and delivery constraints for administrator-authored email to Learning Pass members.
---

Administrator messages go only to members with an active Learning Pass at the moment the message is queued; check active access again before delivery. Respect the member's separate Learning Pass message preference, which is independent of course-update notifications. Do not bulk email from development.

**Why:** Membership can change while a campaign is queued, and a course-update opt-out does not describe general messages to members. An accidental development dispatch or duplicate bulk message would affect many real people.

**How to apply:** Snapshot recipient IDs on admin confirmation, send individually to verified email addresses, and honor disabled/banned accounts and opt-outs at dispatch. Persist each dispatch attempt before handing it to the provider; keep one immutable idempotency key and the original retry deadline. After that window, expose uncertainty to the admin rather than risking a duplicate resend.

Self-tests are separate from campaigns: deliver only to the acting administrator's current verified primary address, without requiring Learning Pass membership or creating bulk-send records. Keep the production-only delivery boundary even for self-tests.

**Why:** A draft preview must not enroll members or appear to be an approved campaign. A verified secondary address must not silently replace the primary address promised by the interface.

**How to apply:** Resolve the recipient from the authenticated Clerk identity at send time, not a cached account email or client-supplied target. Preserve the draft and require a separate confirmation for a member campaign.
