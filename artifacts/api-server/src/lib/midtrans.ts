import { createHash, randomUUID, timingSafeEqual } from "node:crypto";
import { site } from "@workspace/site-config";

// Price and promo code: lib/site-config/site.config.ts (learningPass).
export const LEARNING_PASS_AMOUNT = site.learningPass.price;
export const LEARNING_PASS_CURRENCY = site.currency;
export const LEARNING_PASS_PROMO_CODE = site.learningPass.promoCode.trim().toUpperCase();
export const LEARNING_PASS_PROMO_DISCOUNT = site.learningPass.promoDiscount;

/** Midtrans is optional: without a server key the platform still runs (free courses, manual grants). */
export function isMidtransConfigured(): boolean {
  return Boolean(process.env.MIDTRANS_SERVER_KEY?.trim());
}

export type LearningPassQuote = {
  standardAmount: number;
  discountAmount: number;
  amount: number;
  currency: string;
  promoCode: string | null;
};

export function quoteLearningPass(promoCode?: string): LearningPassQuote | null {
  const normalizedCode = promoCode?.trim().toUpperCase();
  if (normalizedCode && (!LEARNING_PASS_PROMO_CODE || normalizedCode !== LEARNING_PASS_PROMO_CODE)) return null;
  if (promoCode !== undefined && !normalizedCode) return null;

  const discountAmount = normalizedCode ? LEARNING_PASS_PROMO_DISCOUNT : 0;
  return {
    standardAmount: LEARNING_PASS_AMOUNT,
    discountAmount,
    amount: LEARNING_PASS_AMOUNT - discountAmount,
    currency: LEARNING_PASS_CURRENCY,
    promoCode: normalizedCode ?? null,
  };
}

type MidtransNotification = {
  order_id: string;
  status_code: string;
  gross_amount: string;
  signature_key: string;
  transaction_status: string;
  fraud_status?: string;
  transaction_id?: string;
};

export type MidtransStatus = {
  order_id?: string;
  status_code?: string;
  gross_amount?: string;
  transaction_status?: string;
  fraud_status?: string;
  transaction_id?: string;
};

function getServerKey(): string {
  const key = process.env.MIDTRANS_SERVER_KEY;
  if (!key) {
    throw new Error("MIDTRANS_SERVER_KEY is not configured");
  }
  return key;
}

function isProduction(): boolean {
  return process.env.MIDTRANS_IS_PRODUCTION === "true";
}

function snapUrl(): string {
  return isProduction()
    ? "https://app.midtrans.com/snap/v1/transactions"
    : "https://app.sandbox.midtrans.com/snap/v1/transactions";
}

function coreApiUrl(orderId: string): string {
  const host = isProduction()
    ? "https://api.midtrans.com"
    : "https://api.sandbox.midtrans.com";
  return `${host}/v2/${encodeURIComponent(orderId)}/status`;
}

function authHeader(): string {
  return `Basic ${Buffer.from(`${getServerKey()}:`).toString("base64")}`;
}

function normalizedAmount(amount: string): string {
  const numeric = Number(amount);
  return Number.isSafeInteger(numeric) ? String(numeric) : "";
}

export function createLearningPassOrderId(): string {
  return `LP-${Date.now()}-${randomUUID().replaceAll("-", "").slice(0, 16)}`;
}

export function createWorkshopOrderId(): string {
  return `WS-${Date.now()}-${randomUUID().replaceAll("-", "").slice(0, 16)}`;
}

export function parseMidtransNotification(body: unknown): MidtransNotification | null {
  if (!body || typeof body !== "object" || Array.isArray(body)) return null;
  const record = body as Record<string, unknown>;
  const asRequiredString = (value: unknown): string | null =>
    typeof value === "string" && value.length > 0 ? value : null;
  const asString = (value: unknown): string | null =>
    typeof value === "string" || typeof value === "number" ? String(value) : null;

  const orderId = asRequiredString(record.order_id);
  const statusCode = asString(record.status_code);
  const grossAmount = asString(record.gross_amount);
  const signature = asRequiredString(record.signature_key);
  const transactionStatus = asRequiredString(record.transaction_status);
  if (
    !orderId ||
    orderId.length > 64 ||
    !statusCode ||
    !grossAmount ||
    !signature ||
    !transactionStatus
  ) {
    return null;
  }

  return {
    order_id: orderId,
    status_code: statusCode,
    gross_amount: grossAmount,
    signature_key: signature,
    transaction_status: transactionStatus,
    fraud_status:
      typeof record.fraud_status === "string"
        ? record.fraud_status
        : undefined,
    transaction_id:
      typeof record.transaction_id === "string"
        ? record.transaction_id
        : undefined,
  };
}

export function verifiesMidtransNotification(
  notification: MidtransNotification,
): boolean {
  const expected = createHash("sha512")
    .update(
      `${notification.order_id}${notification.status_code}${notification.gross_amount}${getServerKey()}`,
    )
    .digest("hex");
  const supplied = notification.signature_key;

  if (supplied.length !== expected.length) return false;
  return timingSafeEqual(Buffer.from(supplied, "utf8"), Buffer.from(expected, "utf8"));
}

export function isExpectedLearningPassAmount(amount: string): boolean {
  return normalizedAmount(amount) === String(LEARNING_PASS_AMOUNT);
}

export function isExpectedPaymentAmount(amount: string, expectedAmount: number): boolean {
  return normalizedAmount(amount) === String(expectedAmount);
}

export function paymentStateFromMidtrans(input: {
  transactionStatus: string;
  fraudStatus?: string;
}): "pending" | "paid" | "failed" {
  if (
    input.transactionStatus === "settlement" ||
    (input.transactionStatus === "capture" && input.fraudStatus === "accept")
  ) {
    return "paid";
  }

  if (
    [
      "deny",
      "cancel",
      "expire",
      "failure",
      "refund",
      "partial_refund",
      "chargeback",
      "partial_chargeback",
    ].includes(input.transactionStatus)
  ) {
    return "failed";
  }

  return "pending";
}

export async function createMidtransCheckout(input: {
  orderId: string;
  amount: number;
  item: {
    id: string;
    name: string;
  };
  finishUrl?: string;
  notificationUrl: string;
}): Promise<{ redirectUrl: string }> {
  if (!Number.isSafeInteger(input.amount) || input.amount <= 0) {
    throw new Error("Midtrans checkout amount must be a positive integer");
  }
  const response = await fetch(snapUrl(), {
    method: "POST",
    headers: {
      Authorization: authHeader(),
      "Content-Type": "application/json",
      Accept: "application/json",
      "X-Override-Notification": input.notificationUrl,
    },
    body: JSON.stringify({
      transaction_details: {
        order_id: input.orderId,
          gross_amount: input.amount,
      },
      item_details: [
        {
            id: input.item.id,
            price: input.amount,
          quantity: 1,
            name: input.item.name,
        },
      ],
      callbacks: input.finishUrl ? { finish: input.finishUrl } : undefined,
    }),
  });

  const payload = (await response.json().catch(() => null)) as
    | { redirect_url?: unknown; error_messages?: unknown }
    | null;

  if (!response.ok || typeof payload?.redirect_url !== "string") {
    const providerMessage = Array.isArray(payload?.error_messages)
      ? payload.error_messages.filter((item) => typeof item === "string").join("; ")
      : "";
    throw new Error(
      `Midtrans checkout rejected (HTTP ${response.status})${
        providerMessage ? `: ${providerMessage}` : ""
      }`,
    );
  }

  return { redirectUrl: payload.redirect_url };
}

export async function getMidtransPaymentStatus(
  orderId: string,
): Promise<MidtransStatus | null> {
  const response = await fetch(coreApiUrl(orderId), {
    headers: {
      Authorization: authHeader(),
      Accept: "application/json",
    },
  });
  const payload = (await response.json().catch(() => null)) as MidtransStatus | null;

  if (response.status === 404) {
    return null;
  }
  if (!response.ok || !payload) {
    throw new Error("Midtrans could not verify the payment");
  }

  return payload;
}