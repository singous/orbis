import { expect, test } from "@playwright/test";
import { installSession, pagination, user, workspace } from "../fixtures/session";

for (const phase of ["route", "data"] as const) test(`Bot keeps its workspace geometry while waiting for ${phase}`, async ({ page }) => {
  await installSession(page);
  let release!: () => void;
  const gate = new Promise<void>(resolve => { release = resolve; });
  if (phase === "route") {
    await page.route(/\/BotsPage(?:-[^/]+\.js|\.tsx)(?:\?.*)?$/, async route => { await gate; await route.continue(); });
  }
  await page.route("**/api/v1/**", async route => {
    const path = new URL(route.request().url()).pathname;
    if (phase === "data" && path.endsWith("/bots")) await gate;
    const data = path.endsWith("/me") ? user : path.endsWith("/workspaces") ? { items: [workspace], pagination } : { items: [], pagination };
    await route.fulfill({ json: { code: "OK", message: "", request_id: "load", data } });
  });
  await page.goto("/bots", { waitUntil: "domcontentloaded" });
  const status = page.getByRole("status", { name: phase === "route" ? "正在打开 Bot…" : "正在读取 Bot…" });
  const rail = page.locator(".workspace-main-navigation");
  let top: number | undefined;
  try {
    await expect(status).toBeVisible();
    await expect(status.locator("[data-boneyard-bone]").first()).toBeVisible();
    top = (await status.locator("[data-boneyard-bone]").first().boundingBox())?.y;
    await expect(rail).toHaveCSS("width", "300px");
    await expect(page.getByRole("heading", { name: "首页" })).toHaveCount(0);
  } finally { release(); }
  await expect(page.getByRole("heading", { name: "创建你的第一个 Bot" })).toBeVisible();
  await expect(rail).toHaveCSS("width", "300px");
  await expect(status).toHaveCount(0);
  const header = await page.getByRole("heading", { name: "创建你的第一个 Bot" }).locator("..").boundingBox();
  expect(top).toBeDefined();
  expect(header?.y).toBeCloseTo(top!, 0);
});

test("a deep task link never flashes the profile form", async ({ page }) => {
  await installSession(page);
  const id = "00000000-0000-4000-8000-000000000004";
  const task = "00000000-0000-4000-8000-000000000005";
  let release!: () => void;
  const gate = new Promise<void>(resolve => { release = resolve; });
  await page.route("**/api/v1/**", async route => {
    const path = new URL(route.request().url()).pathname;
    if (path.endsWith("/bots")) await gate;
    const data = path.endsWith("/me") ? user : path.endsWith("/workspaces") ? { items: [workspace], pagination } : { items: [], pagination };
    await route.fulfill({ json: { code: "OK", message: "", request_id: "task-load", data } });
  });
  await page.goto(`/bots/${id}?task=${task}`, { waitUntil: "domcontentloaded" });
  try {
    const status = page.getByRole("status", { name: "正在打开任务…" });
    await expect(status.locator("[data-boneyard-bone]").first()).toBeVisible();
    await expect(page.getByRole("heading", { name: "创建你的第一个 Bot" })).toHaveCount(0);
    await expect(page.getByRole("status", { name: "正在打开 Bot…" })).toHaveCount(0);
  } finally { release(); }
});
