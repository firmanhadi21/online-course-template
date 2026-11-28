import type { Workshop } from "@workspace/db";

export type LiveEventType = "workshop" | "webinar";
export type LiveEventAccessType = "free" | "paid" | "member_only";

export function normalizeLiveEventType(value: string): LiveEventType {
  return value === "webinar" ? "webinar" : "workshop";
}

export function normalizeLiveEventAccess(
  event: Pick<Workshop, "eventType" | "pricingType">,
): LiveEventAccessType {
  if (normalizeLiveEventType(event.eventType) === "webinar") {
    return event.pricingType === "member_only" ? "member_only" : "free";
  }
  return event.pricingType === "paid" || event.pricingType === "exclusive"
    ? "paid"
    : "free";
}

export function hasLiveEventAccess(input: {
  eventType: string;
  accessType: LiveEventAccessType;
  hasLearningPass: boolean;
}): boolean {
  return (
    normalizeLiveEventType(input.eventType) === "workshop" ||
    input.accessType === "free" ||
    input.hasLearningPass
  );
}