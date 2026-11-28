/**
 * Your platform's identity. Edit this one file to make the template yours.
 *
 * Every page, email and the browser title read from here. Text that visitors see comes in two languages
 * ("id" Indonesian, "en" English); set `defaultLocale` to the one most of your learners use. Visitors can switch
 * language from the footer.
 *
 * Secrets (API keys, passwords) never go here: they go in environment variables. See `.env.example`.
 */

export type Locale = "id" | "en";
export type Localized = Record<Locale, string>;

export type SiteConfig = {
  /** Short brand name: navbar alt text, page titles, email sender name. */
  name: string;
  /** Person or organisation that runs the platform: copyright line, default blog author. */
  owner: string;
  /** Language shown on first visit. */
  defaultLocale: Locale;
  /** One line under the brand name in the footer and in search results. */
  tagline: Localized;
  /** Big headline on the home page (two lines; the second is highlighted). */
  hero: { title: Localized; highlight: Localized; subtitle: Localized };
  /** Logo in /public. Bump `logoVersion` whenever you replace the file so browsers fetch the new one. */
  logo: { path: string; version: string };
  /** Where learners and the payment provider can reach you. Shown on the legal pages and in emails. */
  contactEmail: string;
  /** Links in the footer's second column (your website, YouTube, tutorials ...). Leave empty to hide it. */
  externalLinks: { label: Localized; href: string }[];
  /** Google Analytics measurement ID (G-XXXXXXX). Empty = no analytics script. */
  googleAnalyticsId: string;
  /** Currency for prices. Midtrans only accepts IDR. */
  currency: "IDR";
  /**
   * Optional sections. Turning one off hides its pages and navbar links. Payments, Discord and email are switched
   * on separately by their environment variables, because they need accounts with those services.
   */
  sections: { blog: boolean; workshops: boolean; webinars: boolean; learningPass: boolean };
  /** Learning Pass: one payment that unlocks every exclusive course, for life. */
  learningPass: {
    /** Price in whole currency units (Rupiah). */
    price: number;
    /** Promo code learners can type at checkout; empty = promo codes are refused. */
    promoCode: string;
    /** Amount taken off the price when the promo code is used. */
    promoDiscount: number;
    /** Discount (percent) Learning Pass holders get on paid workshops; 0 = none. */
    workshopDiscountPercent: number;
  };
};

export const site: SiteConfig = {
  name: "Kursusku",
  owner: "Your Name",
  defaultLocale: "en",
  tagline: {
    id: "Kursus daring, workshop, dan sumber belajar yang praktis.",
    en: "Practical online courses, workshops and learning resources.",
  },
  hero: {
    title: { id: "Belajar keterampilan baru.", en: "Learn a new skill." },
    highlight: { id: "Sesuai ritme Anda.", en: "At your own pace." },
    subtitle: {
      id: "Kursus praktis dengan video, latihan, dan kuis, ditambah workshop langsung bersama pengajar.",
      en: "Hands-on courses with videos, exercises and quizzes, plus live workshops with the instructor.",
    },
  },
  logo: { path: "logo.svg", version: "1" },
  contactEmail: "hello@example.com",
  externalLinks: [{ label: { id: "Situs pribadi", en: "Personal website" }, href: "https://example.com" }],
  googleAnalyticsId: "",
  currency: "IDR",
  sections: { blog: true, workshops: true, webinars: true, learningPass: true },
  learningPass: { price: 149_000, promoCode: "WELCOME50", promoDiscount: 74_500, workshopDiscountPercent: 30 },
};
