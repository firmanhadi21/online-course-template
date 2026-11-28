/**
 * Interface text in two languages. Usage anywhere (components, helpers, tests):
 *
 *   import { t } from "@/i18n";
 *   t("nav.catalog")                       // "Catalogue" / "Katalog"
 *   t("lesson.progress", { done: 3, total: 8 })   // "{done} of {total}" placeholders
 *
 * Strings live in ./locales/id.ts (the reference) and ./locales/en.ts; TypeScript fails the build if a key exists
 * in one language and not the other. The language is fixed for a page load: setLocale() stores the choice and
 * reloads, so plain t() calls never show stale text.
 */
import { site, type Locale, type Localized } from "@workspace/site-config";
import { id } from "./locales/id";
import { en } from "./locales/en";

export type { Locale };
const DICTS = { id, en } as const;
const KEY = "locale";

function initialLocale(): Locale {
  try {
    const saved = globalThis.localStorage?.getItem(KEY);
    if (saved === "id" || saved === "en") return saved;
  } catch {
    // storage blocked (private window): fall back to the site default
  }
  return site.defaultLocale;
}

let current: Locale = initialLocale();

export function getLocale(): Locale {
  return current;
}

/** Change language for this browser and reload so every string follows. */
export function setLocale(locale: Locale, reload = true): void {
  current = locale;
  try {
    globalThis.localStorage?.setItem(KEY, locale);
  } catch {
    // ignore: the choice just won't survive a reload
  }
  if (typeof document !== "undefined") document.documentElement.lang = locale;
  if (reload && typeof window !== "undefined" && typeof window.location?.reload === "function") window.location.reload();
}

type Leaves<T, P extends string = ""> = {
  [K in keyof T & string]: T[K] extends string ? `${P}${K}` : Leaves<T[K], `${P}${K}.`>;
}[keyof T & string];
export type MessageKey = Leaves<typeof id>;

function lookup(dict: unknown, key: string): string | undefined {
  let node: unknown = dict;
  for (const part of key.split(".")) {
    if (node === null || typeof node !== "object") return undefined;
    node = (node as Record<string, unknown>)[part];
  }
  return typeof node === "string" ? node : undefined;
}

/** Translate a key; {name} placeholders are filled from `vars`. Missing English falls back to Indonesian. */
export function t(key: MessageKey, vars?: Record<string, string | number>): string {
  const raw = lookup(DICTS[current], key) ?? lookup(DICTS.id, key) ?? key;
  if (!vars) return raw;
  return raw.replace(/\{(\w+)\}/g, (m, name: string) => (name in vars ? String(vars[name]) : m));
}

/** Pick the current language from a { id, en } pair (used for text in site.config.ts). */
export function pick(text: Localized): string {
  return text[current] || text.id;
}

/** BCP 47 tag for Intl / toLocaleString: dates, numbers, currency. */
export function intlLocale(): string {
  return current === "id" ? "id-ID" : "en-GB";
}

export function formatDate(value: Date | string | number, options?: Intl.DateTimeFormatOptions): string {
  return new Date(value).toLocaleDateString(intlLocale(), options);
}

export function formatNumber(value: number, options?: Intl.NumberFormatOptions): string {
  return value.toLocaleString(intlLocale(), options);
}

export function formatMoney(amount: number): string {
  return new Intl.NumberFormat(intlLocale(), { style: "currency", currency: site.currency, maximumFractionDigits: 0 })
    .format(amount);
}
