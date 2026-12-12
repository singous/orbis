import assert from "node:assert/strict";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { resolveConfig } from "vite";

const root = fileURLToPath(new URL("../../", import.meta.url));

test("test servers cannot replace a running Orbis dev server's optimized chunks", async t => {
  const keys = ["VITEST", "ORBIS_E2E_DIR"];
  for (const key of keys) {
    const original = process.env[key];
    t.after(() => {
      if (original === undefined) delete process.env[key];
      else process.env[key] = original;
    });
    delete process.env[key];
  }

  const cacheDir = async () => (await resolveConfig({ root, logLevel: "silent" }, "serve")).cacheDir;
  const dev = await cacheDir();
  process.env.VITEST = "1"; // playwright.ui.config.ts runs Vite in development mode too.
  const ui = await cacheDir();
  delete process.env.VITEST;
  process.env.ORBIS_E2E_DIR = root;
  const e2e = await cacheDir();

  assert.notEqual(dev, ui);
  assert.notEqual(dev, e2e);
  assert.notEqual(ui, e2e);
});
