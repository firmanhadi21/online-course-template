import { ReplitConnectors } from "@replit/connectors-sdk";
import { site } from "@workspace/site-config";

const RESEND_CONNECTOR_NAME = "resend";
const RESEND_API_URL = "https://api.resend.com/emails";

/**
 * Resend's shared `resend.dev` sending domain can only deliver to the email
 * address on the connected Resend account itself -- every other recipient
 * gets a 403. Silently defaulting to it would make buyer notifications look
 * configured while actually dropping every real send, so a verified sender
 * is required explicitly instead: set RESEND_FROM_EMAIL (e.g.
 * "notifications@yourdomain.com") once a domain is verified in Resend
 * (resend.com/domains). The display name is the site name from site.config.ts.
 */
function fromAddress(): string {
  const configured = process.env.RESEND_FROM_EMAIL?.trim();
  if (!configured) {
    throw new Error(
      "RESEND_FROM_EMAIL is not set. Verify a sending domain at resend.com/domains and set " +
        "RESEND_FROM_EMAIL to an address on that domain before buyer emails can be delivered.",
    );
  }
  const address = configured.match(/<([^>]+)>/)?.[1]?.trim() ?? configured;
  return `${site.name} <${address}>`;
}

export function isEmailConfigured(): boolean {
  return Boolean(process.env.RESEND_FROM_EMAIL?.trim());
}

/**
 * Sends through Resend. With RESEND_API_KEY set (any host) the call goes straight to the Resend API; without it,
 * through Replit's Resend connector (only works inside a Repl with the connector added).
 */
export async function sendEmail(input: {
  to: string | string[];
  subject: string;
  html: string;
  idempotencyKey?: string;
}): Promise<void> {
  const body = { from: fromAddress(), to: input.to, subject: input.subject, html: input.html };
  const apiKey = process.env.RESEND_API_KEY?.trim();
  let response: Response;
  if (apiKey) {
    response = await fetch(RESEND_API_URL, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
        ...(input.idempotencyKey ? { "Idempotency-Key": input.idempotencyKey } : {}),
      },
      body: JSON.stringify(body),
    });
  } else {
    const connectors = new ReplitConnectors();
    response = await connectors.proxy(RESEND_CONNECTOR_NAME, "/emails", {
      method: "POST",
      headers: input.idempotencyKey
        ? { "Idempotency-Key": input.idempotencyKey }
        : undefined,
      body,
    });
  }

  if (!response.ok) {
    const text = await response.text().catch(() => "");
    throw new Error(
      `Resend rejected the email (HTTP ${response.status})${text ? `: ${text}` : ""}`,
    );
  }
}
