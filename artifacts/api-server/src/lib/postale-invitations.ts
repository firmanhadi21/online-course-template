import nodemailer from "nodemailer";
import { site } from "@workspace/site-config";

import { m } from "./i18n";

export type PassInvitation = { email: string; url: string };

function escapeHtml(value: string): string {
  const entities: Record<string, string> = {
    "&": "&amp;",
    '"': "&quot;",
    "'": "&#39;",
    "<": "&lt;",
    ">": "&gt;",
  };
  return value.replace(/[&"'<>]/g, (character) => entities[character]);
}

/**
 * Learning Pass invitations from the admin "manual grant" screen go out over SMTP (Postale by default).
 * The feature is off unless all three are set:
 *   POSTALE_SMTP_USER      SMTP login, e.g. info@yourdomain.com
 *   POSTALE_SMTP_PASSWORD  SMTP password
 *   POSTALE_FROM_EMAIL     sender address (the display name is site.name)
 * POSTALE_SMTP_HOST overrides the default host mail.postale.io (port 465, TLS).
 */
function postaleConfig() {
  const user = process.env.POSTALE_SMTP_USER?.trim();
  const password = process.env.POSTALE_SMTP_PASSWORD;
  const configuredFrom = process.env.POSTALE_FROM_EMAIL?.trim();
  const from = configuredFrom?.match(/<([^>]+)>/)?.[1]?.trim() ?? configuredFrom;
  const host = process.env.POSTALE_SMTP_HOST?.trim() || "mail.postale.io";
  return { user, password, from, host };
}

export function isPostaleConfigured(): boolean {
  const { user, password, from } = postaleConfig();
  return Boolean(user && password && from);
}

export async function sendManualPassInvitation({
  email,
  url,
}: PassInvitation): Promise<void> {
  const { user, password, from, host } = postaleConfig();
  if (!user || !password || !from) {
    throw new Error("POSTALE_SMTP_USER, POSTALE_SMTP_PASSWORD and POSTALE_FROM_EMAIL must all be configured");
  }

  const invitationUrl = new URL(url);
  if (invitationUrl.protocol !== "https:") {
    throw new Error("Clerk invitation URL must use HTTPS");
  }

  const transport = nodemailer.createTransport({
    host,
    port: 465,
    secure: true,
    auth: { user, pass: password },
    connectionTimeout: 10_000,
    greetingTimeout: 10_000,
    socketTimeout: 15_000,
  });

  const link = invitationUrl.toString();
  const safeLink = escapeHtml(link);

  try {
    const result = await transport.sendMail({
      from: { name: site.name, address: from },
      to: email,
      subject: m("email.invitation.subject"),
      text:
        `${m("email.invitation.invited")}\n\n` +
        `${m("email.invitation.openLink", { link })}\n\n` +
        m("email.invitation.followSteps") +
        m("email.invitation.ignore"),
      html: `
        <div style="font-family:Arial,sans-serif;max-width:560px;margin:0 auto;color:#24231f;line-height:1.6">
          <h1 style="font-size:24px;margin-bottom:12px">${m("email.invitation.heading")}</h1>
          <p>${m("email.invitation.invited", { site: `<strong>${escapeHtml(site.name)}</strong>` })}</p>
          <p>${m("email.invitation.useEmail")}</p>
          <p style="margin:28px 0"><a href="${safeLink}" style="background:#bf5a46;color:#fff;padding:13px 20px;border-radius:9px;text-decoration:none">${m("email.invitation.cta")}</a></p>
          <p style="font-size:13px;color:#746f68">${m("email.invitation.ignore")}</p>
        </div>`,
    });
    if (
      !result.accepted.some((address) => String(address).toLowerCase() === email.toLowerCase()) ||
      result.rejected.length > 0
    ) {
      throw new Error("Postale did not accept the invitation recipient");
    }
  } finally {
    transport.close();
  }
}
