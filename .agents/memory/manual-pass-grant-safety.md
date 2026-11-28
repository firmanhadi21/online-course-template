---
name: Manual pass grant safety
description: Safety boundary between Clerk invitations, verified recipients, and payment-owned Learning Pass access.
---

Persist a non-claimable invitation intent before requesting a Clerk invitation, and make an accepted invitation recoverable if the process fails before recording it as pending.

**Why:** An external invitation can be accepted while the local database write fails. Sending first with no recoverable intent strands the recipient because the next attempt may be rejected as a duplicate.

**How to apply:** Only verified Clerk email claims activate pending grants. Reconcile an ambiguous invitation attempt against Clerk for the exact email before retrying creation; do not make a mere intent claimable.

When a verified recipient claims a manual grant, the entitlement must be owned by that independent admin grant even if the learner previously paid.

**Why:** A later refund of the earlier payment must not revoke access that the admin granted separately.

**How to apply:** Keep payment history intact while transferring entitlement ownership to the admin grant; refund logic should affect only access still owned by the refunded order.

For a new recipient, treat the Clerk invitation link as the start of guided account setup. In a single-session browser, offer an explicit account switch before mounting Clerk's sign-up UI, and preserve the invitation ticket through that switch. Let Clerk's prebuilt sign-up flow own the ticket and any required account fields rather than starting a second ticket attempt.

**Why:** A creator already signed in can be redirected away from sign-up to generic sign-in, where the invited address has no account yet. Invitation tickets are one-time credentials; competing sign-up attempts risk consuming them without completing an account.

**How to apply:** Never treat the ticket alone as a Learning Pass entitlement. Activate the pending grant only after a verified Clerk identity signs in and reaches the app API.

When sending a Clerk invitation through a separate SMTP provider, make the verified-email-claimable pending grant durable before handing off the invitation email. Track whether delivery has been confirmed separately from the grant's claimable status, and retry delivery against the same Clerk invitation when it has not.

**Why:** An SMTP timeout can happen after the provider accepts a message. A recipient must not receive a valid ticket while their grant remains non-claimable merely because the sender lost the acknowledgement. SMTP has no exactly-once guarantee, so an ambiguous failure may occasionally yield a duplicate email on retry; keeping the same ticket avoids minting a second credential.

**How to apply:** Keep the preparing state for uncertain Clerk invitation creation, finalize the grant before external mail delivery, and only mark the mail sent after provider acceptance. Keep ticket URLs out of logs and API responses.