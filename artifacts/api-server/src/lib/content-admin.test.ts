import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { getVerifiedPrimaryEmail, hasVerifiedAllowedEmail } from "./content-admin";

describe("hasVerifiedAllowedEmail", () => {
  it("matches only a verified address on the allowlist", () => {
    const allowed = new Set(["boss@example.test"]);
    assert.equal(
      hasVerifiedAllowedEmail(
        [{ emailAddress: "boss@example.test", verification: { status: "verified" } }],
        allowed,
      ),
      true,
    );
    assert.equal(
      hasVerifiedAllowedEmail(
        [{ emailAddress: "boss@example.test", verification: { status: "unverified" } }],
        allowed,
      ),
      false,
    );
    assert.equal(
      hasVerifiedAllowedEmail(
        [{ emailAddress: "someone-else@example.test", verification: { status: "verified" } }],
        allowed,
      ),
      false,
    );
  });
});

describe("getVerifiedPrimaryEmail", () => {
  it("returns the verified primary address", () => {
    const email = getVerifiedPrimaryEmail({
      primaryEmailAddressId: "email_1",
      emailAddresses: [
        { id: "email_1", emailAddress: "primary@example.test", verification: { status: "verified" } },
        { id: "email_2", emailAddress: "secondary@example.test", verification: { status: "verified" } },
      ],
    });
    assert.equal(email, "primary@example.test");
  });

  it("falls back to another verified address if the primary is unverified", () => {
    const email = getVerifiedPrimaryEmail({
      primaryEmailAddressId: "email_1",
      emailAddresses: [
        { id: "email_1", emailAddress: "unverified@example.test", verification: { status: "unverified" } },
        { id: "email_2", emailAddress: "verified@example.test", verification: { status: "verified" } },
      ],
    });
    assert.equal(email, "verified@example.test");
  });

  it("never returns an unverified address, even with no verified alternative", () => {
    const email = getVerifiedPrimaryEmail({
      primaryEmailAddressId: "email_1",
      emailAddresses: [
        { id: "email_1", emailAddress: "unverified@example.test", verification: { status: "unverified" } },
      ],
    });
    assert.equal(email, undefined);
  });

  it("returns undefined for an account with no email addresses", () => {
    assert.equal(getVerifiedPrimaryEmail({ emailAddresses: [] }), undefined);
  });
});
