export type ClerkEmailAddress = {
  id?: string;
  emailAddress: string;
  verification?: {
    status?: string | null;
  } | null;
};

export function hasVerifiedAllowedEmail(
  emailAddresses: ClerkEmailAddress[],
  allowedEmails: Set<string>,
): boolean {
  return emailAddresses.some(
    (address) =>
      address.verification?.status === "verified" &&
      allowedEmails.has(address.emailAddress.toLowerCase()),
  );
}

/**
 * Picks the address a buyer would actually recognize as "my email": their
 * designated primary address if it is verified, otherwise the first
 * verified address on the account. An unverified address is never
 * returned -- Clerk lets a user add an address before confirming it, and
 * sending order/payment confirmations there would leak purchase
 * information to an address the account holder hasn't proven they own.
 */
export function getVerifiedPrimaryEmail(clerkUser: {
  emailAddresses: ClerkEmailAddress[];
  primaryEmailAddressId?: string | null;
}): string | undefined {
  const verified = clerkUser.emailAddresses.filter(
    (address) => address.verification?.status === "verified",
  );
  const primary = verified.find((address) => address.id === clerkUser.primaryEmailAddressId);
  return (primary ?? verified[0])?.emailAddress;
}