import { site } from "@workspace/site-config";
import { formatMoney, formatNumber, getLocale, intlLocale, t, type MessageKey } from "@/i18n";

const availabilityLabels: Record<string, MessageKey> = {
  available: "events.labels.available",
  upcoming: "events.labels.upcoming",
  closed: "events.labels.closed",
};

const pricingLabels: Record<string, MessageKey> = {
  free: "events.labels.free",
  paid: "events.labels.paid",
};

const accessLabels: Record<string, MessageKey> = {
  free: "events.labels.free",
  member_only: "events.labels.memberOnly",
};

function label(map: Record<string, MessageKey>, value: string): string {
  const key = map[value.toLowerCase()];
  return key ? t(key) : value;
}

export function getWorkshopAvailabilityLabel(value: string): string {
  return label(availabilityLabels, value);
}

export function getWorkshopPricingLabel(value: string): string {
  return label(pricingLabels, value);
}

export function getWebinarAccessLabel(value: string): string {
  return label(accessLabels, value);
}

export function formatWebinarSchedule(
  value: string,
  timeZone?: string,
): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return new Intl.DateTimeFormat(intlLocale(), {
    day: "numeric",
    month: "long",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    timeZoneName: "short",
    timeZone,
  }).format(date);
}

/**
 * The one price format used across the site. Indonesian keeps the house style "Rp. 149.000"; other languages use
 * the standard currency format for `site.currency` ("IDR 149,000"). Never contains a non-breaking space.
 */
export function formatIDR(amount: number): string {
  if (getLocale() === "id" && site.currency === "IDR") {
    return `Rp. ${formatNumber(amount, { maximumFractionDigits: 0 })}`;
  }
  return formatMoney(amount).replace(/ /g, " ");
}

/** Learning Pass price from site config (the server reads the same value). */
export const LEARNING_PASS_PRICE = site.learningPass.price;

export const LEARNING_PASS_PRICE_LABEL = formatIDR(LEARNING_PASS_PRICE);
