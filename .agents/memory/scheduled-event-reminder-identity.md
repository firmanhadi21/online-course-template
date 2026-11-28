---
name: Scheduled-event reminder identity
description: Reliability rules for reminders when an event is rescheduled or cancellation races with delivery.
---

Treat a reminder as belonging to one scheduled occurrence, not permanently to the reservation. A meaningful schedule change must requeue that occurrence's reminder state and derive a new provider idempotency identity.

**Why:** marking a reservation "reminded" forever loses reminders after rescheduling, while selecting then sending without coordination lets concurrent workers duplicate email or race a learner's cancellation.

**How to apply:** atomically reset reminder resolution when an event's schedule changes; serialize delivery with cancellation using a shared lock or claim; re-check eligibility after claiming; use a provider idempotency key that changes with the occurrence.