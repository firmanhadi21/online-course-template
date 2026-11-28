import "@testing-library/jest-dom/vitest";
import { cleanup } from "@testing-library/react";
import { afterEach, vi } from "vitest";

// Node 22+ defines its own global `localStorage`, which shadows jsdom's and lacks clear()/key() unless Node is
// started with --localstorage-file. Give tests a complete in-memory Storage instead, on both window and globalThis.
if (typeof globalThis.localStorage?.clear !== "function") {
  class MemoryStorage implements Storage {
    private items = new Map<string, string>();
    get length() { return this.items.size; }
    clear() { this.items.clear(); }
    getItem(key: string) { return this.items.has(key) ? this.items.get(key)! : null; }
    key(index: number) { return [...this.items.keys()][index] ?? null; }
    removeItem(key: string) { this.items.delete(key); }
    setItem(key: string, value: string) { this.items.set(key, String(value)); }
  }
  const storage = new MemoryStorage();
  for (const target of [globalThis, window]) {
    Object.defineProperty(target, "localStorage", { configurable: true, value: storage });
  }
}

const { setLocale } = await import("@/i18n");
// Tests assert the Indonesian (reference) text, whatever site.config.ts uses as its default language.
setLocale("id", false);

Object.defineProperty(window, "scrollTo", {
  configurable: true,
  value: vi.fn(),
});

afterEach(() => {
  cleanup();
  localStorage.clear();
  vi.clearAllMocks();
});
