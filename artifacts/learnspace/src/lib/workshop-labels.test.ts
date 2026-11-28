import { describe, expect, it } from "vitest";

import {
  LEARNING_PASS_PRICE_LABEL,
  formatIDR,
  formatWebinarSchedule,
  getWebinarAccessLabel,
  getWorkshopPricingLabel,
} from "./workshop-labels";

const NON_BREAKING_SPACE = " ";

describe("harga rupiah", () => {
  it("memakai satu format harga di seluruh situs", () => {
    expect(formatIDR(149_000)).toBe("Rp. 149.000");
    expect(formatIDR(0)).toBe("Rp. 0");
    expect(formatIDR(1_500_000)).toBe("Rp. 1.500.000");
  });

  it("tidak memakai spasi tanpa-putus dari format mata uang Intl", () => {
    expect(formatIDR(149_000)).not.toContain(NON_BREAKING_SPACE);
  });

  it("memakai format yang sama untuk label Learning Pass", () => {
    expect(LEARNING_PASS_PRICE_LABEL).toBe("Rp. 149.000");
  });
});

describe("workshop pricing labels", () => {
  it("uses workshop-specific free and paid labels", () => {
    expect(getWorkshopPricingLabel("free")).toBe("Gratis");
    expect(getWorkshopPricingLabel("paid")).toBe("Berbayar");
  });

  it("does not reinterpret unknown values as course exclusivity", () => {
    expect(getWorkshopPricingLabel("exclusive")).toBe("exclusive");
  });
});

describe("webinar labels", () => {
  it("uses distinct free and member-only labels", () => {
    expect(getWebinarAccessLabel("free")).toBe("Gratis");
    expect(getWebinarAccessLabel("member_only")).toBe("Khusus Member");
  });

  it("formats an absolute schedule with an explicit viewer timezone", () => {
    const formatted = formatWebinarSchedule(
      "2026-09-10T03:00:00.000Z",
      "Asia/Jakarta",
    );
    expect(formatted).toContain("10.00");
    expect(formatted).toContain("2026");
  });
});
