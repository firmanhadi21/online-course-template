---
name: Course and workshop access model
description: Product distinction between Learning Pass course access and independently priced workshops.
---

Exclusive courses are available only to users with an active Learning Pass. They are not separate paid workshop products.

Workshops are separate event products. Each workshop has its own price and registration lifecycle; paid workshops use the payment flow independently of course access. Learning Pass holders receive a workshop discount, which is a pricing rule rather than an access restriction.

**Why:** Treating workshops as courses would incorrectly apply Learning Pass entitlement rules and prevent each workshop from having its own price, capacity, and attendee registration. The pass changes the workshop checkout amount but does not make the workshop Learning Pass-only.

**How to apply:** Keep course access decisions based on course type and server-side Learning Pass entitlement. Keep workshop pricing, payment status, capacity, and registration in workshop-specific flows. Calculate and verify the pass discount server-side when creating the workshop transaction, and snapshot the resulting amount on the payment record.