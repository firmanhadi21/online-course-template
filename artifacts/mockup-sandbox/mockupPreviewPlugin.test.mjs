import assert from "node:assert/strict";
import { mkdtemp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { mockupPreviewPlugin } from "./mockupPreviewPlugin.ts";

test("discovers nested previews while excluding private and hidden files", async (t) => {
  const root = await mkdtemp(path.join(tmpdir(), "mockup-discovery-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const files = [
    "Card.tsx", "nested/Chart.tsx", "_Private.tsx",
    "_internal/Secret.tsx", "nested/_Partial.tsx", ".hidden/Hidden.tsx",
    "notes.txt",
  ];
  for (const file of files) {
    const target = path.join(root, "src/components/mockups", file);
    await mkdir(path.dirname(target), { recursive: true });
    await writeFile(target, "export default function Preview() { return null; }");
  }
  const plugin = mockupPreviewPlugin();
  plugin.configResolved({ root });
  await plugin.buildStart();
  const generated = await readFile(
    path.join(root, "src/.generated/mockup-components.ts"), "utf8",
  );
  assert.ok(generated.includes('"./components/mockups/Card.tsx"'));
  assert.ok(generated.includes('"./components/mockups/nested/Chart.tsx"'));
  assert.ok(generated.includes('import("../components/mockups/nested/Chart.tsx")'));
  for (const excluded of ["Private", "Secret", "Partial", "Hidden", "notes"]) {
    assert.ok(!generated.includes(excluded), `${excluded} must not be discovered`);
  }
});
