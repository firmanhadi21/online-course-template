import {
  CreateManualPassGrantBody,
  CreateManualPassGrantResponse,
  ListManualPassGrantsResponse,
} from "@workspace/api-zod";
import { clerkClient } from "@clerk/express";
import { Router, type IRouter, type Request, type Response } from "express";

import {
  beginManualPassGrantInvitation,
  createActiveManualPassGrant,
  discardPreparingManualPassGrant,
  finalizeManualPassGrantInvitation,
  findLocalUserForClerkIdentity,
  findManualPassGrantForEmail,
  listManualPassGrants,
  markManualPassInvitationEmailSent,
  ManualPassGrantError,
  normalizeManualPassGrantEmail,
  withManualGrantEmailLock,
} from "../lib/manual-pass-grants";
import { formatValidationError } from "../lib/api-errors";
import { isPostaleConfigured, sendManualPassInvitation, type PassInvitation } from "../lib/postale-invitations";
import {
  requireAuth,
  requireContentAdmin,
} from "../middlewares/clerkAuthMiddleware";
import { m } from "../lib/i18n";

type InvitationFinalizer = typeof finalizeManualPassGrantInvitation;
type InvitationSender = (input: PassInvitation) => Promise<void>;

class InvitationDeliveryError extends Error {}

function responseGrant(grant: {
  id: number;
  email: string;
  status: string;
  createdAt: Date;
  activatedAt: Date | null;
}) {
  return {
    id: grant.id,
    email: grant.email,
    status: grant.status,
    createdAt: grant.createdAt.toISOString(),
    activatedAt: grant.activatedAt?.toISOString() ?? null,
  };
}

function trustedSignupRedirect(): string | undefined {
  const configured = process.env.LEARNING_PASS_PUBLIC_URL;
  if (!configured) return undefined;
  try {
    const base = new URL(configured);
    if (
      (base.protocol !== "https:" && base.protocol !== "http:") ||
      (process.env.MIDTRANS_IS_PRODUCTION === "true" &&
        base.protocol !== "https:")
    ) {
      return undefined;
    }
    const redirect = new URL("/sign-up", base);
    redirect.searchParams.set("returnTo", "/learning-pass");
    return redirect.toString();
  } catch {
    return undefined;
  }
}

function isDuplicateClerkInvitation(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const clerkError = error as {
    status?: number;
    errors?: Array<{ code?: string }>;
  };
  return (
    clerkError.status === 409 ||
    clerkError.errors?.some((item) =>
      [
        "duplicate_record",
        "invitation_exists",
        "form_identifier_exists",
      ].includes(item.code ?? ""),
    ) === true
  );
}

async function findExistingClerkInvitation(email: string, invitationId?: string): Promise<
  { id: string; url?: string; status: "pending" | "accepted" } | undefined
> {
  const invitations = await clerkClient.invitations.getInvitationList({
    query: email,
  });
  const invitation = invitations.data.find(
    (candidate) =>
      candidate.emailAddress.trim().toLowerCase() === email &&
      (!invitationId || candidate.id === invitationId) &&
      (candidate.status === "pending" || candidate.status === "accepted"),
  );
  return invitation
    ? {
        id: invitation.id,
        url: invitation.url,
        status: invitation.status as "pending" | "accepted",
      }
    : undefined;
}

export function createManualPassGrantsRouter(
  finalizeInvitation: InvitationFinalizer = finalizeManualPassGrantInvitation,
  sendInvitation: InvitationSender = sendManualPassInvitation,
): IRouter {
  const router: IRouter = Router();

  async function deliverInvitation(
    email: string,
    invitation: { url?: string; status: "pending" | "accepted" },
  ): Promise<void> {
    if (invitation.status === "accepted") return;
    if (!invitation.url) {
      throw new InvitationDeliveryError("Clerk did not return an invitation URL");
    }
    try {
      await sendInvitation({ email, url: invitation.url });
    } catch {
      // A Clerk ticket is a credential; never include it in logs or errors.
      throw new InvitationDeliveryError("Postale invitation delivery failed");
    }
  }

  router.use("/creator/learning-pass/grants", requireAuth, requireContentAdmin);

  router.get(
    "/creator/learning-pass/grants",
    async (_req: Request, res: Response): Promise<void> => {
      const grants = await listManualPassGrants();
      res.json(
        ListManualPassGrantsResponse.parse(grants.map(responseGrant)),
      );
    },
  );

  router.post(
    "/creator/learning-pass/grants",
    async (req: Request, res: Response): Promise<void> => {
      const parsed = CreateManualPassGrantBody.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({
          error: formatValidationError(parsed.error, "Email"),
        });
        return;
      }

      let email: string;
      try {
        email = normalizeManualPassGrantEmail(parsed.data.email);
      } catch (error) {
        if (error instanceof ManualPassGrantError) {
          res.status(error.statusCode).json({ error: m("grants.invalidEmail") });
          return;
        }
        throw error;
      }

      await withManualGrantEmailLock(email, async () => {
        const priorGrant = await findManualPassGrantForEmail(email);
        if (
          priorGrant &&
          (priorGrant.status === "active" ||
            (priorGrant.status === "pending" && priorGrant.invitationEmailSentAt))
        ) {
          res.status(409).json({
            error: m("grants.alreadyProcessed"),
          });
          return;
        }

        if (priorGrant?.status === "pending") {
          try {
            const invitation = await findExistingClerkInvitation(
              email,
              priorGrant.clerkInvitationId ?? undefined,
            );
            if (
              !invitation ||
              invitation.id !== priorGrant.clerkInvitationId ||
              invitation.status !== "pending"
            ) {
              res.status(409).json({
                error: m("grants.oldInvitationUnsendable"),
              });
              return;
            }
            await deliverInvitation(email, invitation);
            await markManualPassInvitationEmailSent({
              email,
              clerkInvitationId: invitation.id,
            });
            res.status(200).json(
              CreateManualPassGrantResponse.parse(responseGrant(priorGrant)),
            );
          } catch (error) {
            req.log.warn(
              error instanceof InvitationDeliveryError
                ? error.message
                : "Could not complete pending invitation delivery",
            );
            res.status(503).json({
              error: m("grants.invitationNotSent"),
            });
          }
          return;
        }

        type ClerkUser = Awaited<
          ReturnType<typeof clerkClient.users.getUserList>
        >["data"][number];
        let matchingClerkUser: ClerkUser | undefined;
        let hasUnverifiedClerkAddress = false;
        try {
          const users = await clerkClient.users.getUserList({
            emailAddress: [email],
            limit: 10,
          });
          const matchingProfiles = users.data.filter((user) =>
            user.emailAddresses.some(
              (address) =>
                address.emailAddress.trim().toLowerCase() === email,
            ),
          );
          const verifiedProfiles = matchingProfiles.filter((user) =>
            user.emailAddresses.some(
              (address) =>
                address.emailAddress.trim().toLowerCase() === email &&
                address.verification?.status === "verified",
            ),
          );
          if (verifiedProfiles.length > 1) {
            res.status(409).json({ error: m("grants.multipleAccounts") });
            return;
          }
          matchingClerkUser = verifiedProfiles[0];
          hasUnverifiedClerkAddress =
            !matchingClerkUser && matchingProfiles.length > 0;
        } catch (error) {
          req.log.warn({ err: error }, "Could not look up Clerk account for grant");
          res.status(503).json({
            error: m("grants.clerkUnavailable"),
          });
          return;
        }

        if (hasUnverifiedClerkAddress) {
          res.status(409).json({
            error: m("grants.emailUnverified"),
          });
          return;
        }

        if (matchingClerkUser) {
          if (priorGrant?.status === "preparing") {
            try {
              const invitation = await findExistingClerkInvitation(email);
              if (invitation) {
                const pending = await finalizeInvitation({
                  email,
                  clerkInvitationId: invitation.id,
                });
                res.status(201).json(
                  CreateManualPassGrantResponse.parse(responseGrant(pending)),
                );
                return;
              }
              await discardPreparingManualPassGrant(email);
            } catch (error) {
              req.log.warn(
                { err: error },
                "Could not recover a prepared Learning Pass invitation",
              );
              res.status(503).json({
                error: m("grants.invitationUnrecoverable"),
              });
              return;
            }
          }

          let userId: string;
          try {
            userId = await findLocalUserForClerkIdentity({
              externalId: matchingClerkUser.externalId,
              clerkUserId: matchingClerkUser.id,
              verifiedEmail: email,
            });
          } catch (error) {
            if (error instanceof ManualPassGrantError) {
              res.status(error.statusCode).json({
                error: m("grants.mappingConflict"),
              });
              return;
            }
            throw error;
          }

          try {
            const grant = await createActiveManualPassGrant({
              email,
              userId,
              createdByUserId: req.dbUser!.id,
            });
            res.status(201).json(
              CreateManualPassGrantResponse.parse(responseGrant(grant)),
            );
          } catch (error) {
            if (error instanceof ManualPassGrantError) {
              const messages = {
                duplicate: m("grants.alreadyProcessed"),
                active: m("grants.alreadyActive"),
                pending_payment: m("payment.learningPassPending"),
                invalid_email: m("grants.invalidEmail"),
                user_mapping_conflict: m("grants.mappingConflict"),
              };
              res.status(error.statusCode).json({ error: messages[error.code] });
              return;
            }
            throw error;
          }
          return;
        }

        const redirectUrl = trustedSignupRedirect();
        if (!redirectUrl) {
          req.log.error("LEARNING_PASS_PUBLIC_URL is unavailable for invitation");
          res.status(503).json({
            error: m("grants.invitationUnavailable"),
          });
          return;
        }
        if (!isPostaleConfigured() && sendInvitation === sendManualPassInvitation) {
          res.status(503).json({
            error: m("grants.senderNotConfigured"),
          });
          return;
        }

        let preparingGrant = priorGrant;
        try {
          if (!preparingGrant) {
            preparingGrant = await beginManualPassGrantInvitation({
              email,
              createdByUserId: req.dbUser!.id,
            });
          }

          // A prior request may have sent the invitation but failed before
          // committing its pending state. Recover Clerk's accepted operation
          // before attempting another create.
          if (priorGrant?.status === "preparing") {
            const existingInvitation = await findExistingClerkInvitation(email);
            if (existingInvitation) {
              const pending = await finalizeInvitation({
                email,
                clerkInvitationId: existingInvitation.id,
              });
              await deliverInvitation(email, existingInvitation);
              if (existingInvitation.status === "pending") {
                await markManualPassInvitationEmailSent({
                  email,
                  clerkInvitationId: existingInvitation.id,
                });
              }
              res.status(201).json(
                CreateManualPassGrantResponse.parse(responseGrant(pending)),
              );
              return;
            }
          }

          const invitation = await clerkClient.invitations.createInvitation({
            emailAddress: email,
            redirectUrl,
            notify: false,
            ignoreExisting: false,
          });
          const pending = await finalizeInvitation({
            email,
            clerkInvitationId: invitation.id,
          });
          await deliverInvitation(email, { url: invitation.url, status: "pending" });
          await markManualPassInvitationEmailSent({
            email,
            clerkInvitationId: invitation.id,
          });
          res.status(201).json(
            CreateManualPassGrantResponse.parse(responseGrant(pending)),
          );
        } catch (error) {
          if (isDuplicateClerkInvitation(error)) {
            try {
              const existingInvitation = await findExistingClerkInvitation(email);
              if (existingInvitation) {
                const pending = await finalizeInvitation({
                  email,
                  clerkInvitationId: existingInvitation.id,
                });
                await deliverInvitation(email, existingInvitation);
                if (existingInvitation.status === "pending") {
                  await markManualPassInvitationEmailSent({
                    email,
                    clerkInvitationId: existingInvitation.id,
                  });
                }
                res.status(201).json(
                  CreateManualPassGrantResponse.parse(responseGrant(pending)),
                );
                return;
              }
            } catch (recoveryError) {
              req.log.warn(
                { err: recoveryError },
                "Failed to recover a duplicate Clerk invitation",
              );
              res.status(503).json({
                error: m("grants.invitationUnrecoverable"),
              });
              return;
            }
            res.status(409).json({ error: m("grants.invitationExists") });
            return;
          }
          if (error instanceof InvitationDeliveryError) {
            req.log.warn(error.message);
            res.status(503).json({
              error: m("grants.invitationNotSent"),
            });
            return;
          }
          req.log.warn({ err: error }, "Clerk invitation or grant finalization failed");
          res.status(503).json({
            error: m("grants.invitationFailed"),
          });
        }
      });
    },
  );

  return router;
}

const router = createManualPassGrantsRouter();

export default router;