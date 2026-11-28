import type { Shape } from "../shape";
import type { common as Id } from "../id/common";

/** English strings for the "common" area. Same keys as ../id/common.ts (TypeScript checks this). */
export const common: Shape<typeof Id> = {
  loadingContent: "Loading learning content",
  verifyingAccount: "Checking your account...",
  contentUnavailable: "Learning content unavailable",
  contentUnavailableBody: "{site} could not load the course library from the server. Try again or go back to the catalogue.",
  retry: "Try again",
  catalog: "Catalogue",
  notFoundTitle: "404 Page Not Found",
  notFoundBody: "The page you are looking for does not exist or may have moved.",
  missingClerkKey: "VITE_CLERK_PUBLISHABLE_KEY is missing from the .env file",
  language: "Language",
  errorTitle: "Something went wrong",
  errorBody: "This part of the app ran into a problem. The rest of the app is still working.",
  auth: {
    signOutFailed: "Could not sign out of the current account. Please try again.",
    preparingInvitation: "Preparing your invitation…",
    invitationTitle: "Accept your Learning Pass invitation",
    invitationOtherAccount:
      "You are signed in with a different account. To accept the invitation, sign out first, then continue with the email address that received it.",
    switchingAccount: "Switching account…",
    signOutAndContinue: "Sign out and continue",
    invitationHint: "Continue with the email address that received the invitation. You do not need to wait for a password email.",
  },
};
