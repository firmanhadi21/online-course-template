---
name: Payment order uncertainty
description: Durable safety rules for payment creation failures, callbacks, and entitlement updates.
---

Treat a timeout or connection failure during provider order creation as an unknown outcome, not a failed order. Keep that order blocking replacement purchases until the provider definitively confirms it does not exist or returns a terminal state.

**Why:** A provider may accept an order before the network fails. Reopening checkout immediately can double-charge the learner and create conflicting entitlement/refund ownership.

**How to apply:** Serialize purchase creation per learner, serialize lifecycle updates per provider order, make retries conditional on durable state, and derive finish/notification destinations only from trusted server configuration rather than request headers.

Provider notification status codes and provider status-lookup HTTP codes are different protocols; validate the signed notification plus order/amount/current transaction status, not equality of those response codes. A valid Midtrans notification should be acknowledged with HTTP 200.

**Why:** A legitimate Midtrans `expire` notification used status code `202`, while the status lookup returns its own response code; comparing them caused valid callbacks to receive HTTP 400 and be retried.

**How to apply:** Keep signature verification and server-side status reconciliation, but do not compare notification `status_code` to the status endpoint's `status_code`; return 200 after successful processing.

Treat a confirmed refund, chargeback, or other final provider failure as terminal against older success responses.

**Why:** Concurrent status checks may fetch a settlement before the refund is processed, then apply that stale settlement after the refund and incorrectly restore access.

**How to apply:** Check the persisted terminal state while holding the order lock before applying a provider update; an older success or pending response must not reopen that payment.