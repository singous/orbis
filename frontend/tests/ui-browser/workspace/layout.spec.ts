import { expect, test } from "@playwright/test";
import { desktopRailWidth, documentNavWidth } from "../../e2e/helpers/workspace-rendering";
import { expectVisibleKeyboardFocus } from "../fixtures/media";
import { SIDEBAR_MOTION_DURATION_MS } from "../../../src/features/workspace/workspace-sidebar-config";
import { installSession, pagination, user, workspace } from "../fixtures/session";

for (const surface of ["web", "desktop"] as const) for (const theme of ["light", "dark"] as const) for (const width of [1280, 390]) {
  test(`${surface} ${theme} workspace at ${width}px keeps its navigation tracks and drawers`, async ({ page }) => {
    await installSession(page);
    await page.addInitScript(({ surface, theme }) => {
      localStorage.setItem("orbis.appearance", theme);
      if (surface === "desktop") Object.assign(window, { __ORBIS_HOST__: { surface } });
    }, { surface, theme });
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.setViewportSize({ width, height: 900 });
    await page.route("**/api/v1/**", async route => {
      const path = new URL(route.request().url()).pathname;
      const data = path === "/api/v1/me" ? user : path === "/api/v1/workspaces" ? { items: [workspace], pagination } : { items: [], pagination };
      await route.fulfill({ json: { code: "OK", message: "", request_id: "workspace-layout", data } });
    });
    await page.goto("/settings/account");
    await expect(page.getByRole("heading", { name: "个人资料", exact: true })).toBeVisible();
    await page.evaluate(() => document.fonts.ready);
    await expect(page.locator(".workspace-sidebar")).toHaveCSS("transition-property", "none");
    const navigation = page.locator(".workspace-main-navigation");
    const rail = page.getByRole("complementary", { name: "应用导航", exact: true });
    const main = page.getByRole("region", { name: "主工作区", exact: true });
    if (width === 1280) {
      await expect(navigation).toHaveCSS("width", `${documentNavWidth}px`);
      await expect(rail).toHaveCSS("width", `${desktopRailWidth}px`);
      const navBounds = (await navigation.boundingBox())!;
      expect(navBounds.x).toBe(0);
      expect(navBounds.y).toBe(0);
      expect((await main.boundingBox())!.x).toBe(documentNavWidth);
      await expect(navigation).toHaveCSS("border-radius", "0px");
      await expect(navigation).toHaveCSS("box-shadow", "none");
      await expect(navigation).toHaveCSS("border-width", "0px");
      await expect(page.locator(".workspace-topbar")).toHaveCount(0);
      await expect(page.locator(".workspace-sidebar-inner")).toHaveCSS("width", "180px");
      const resize = page.getByRole("separator", { name: "调整侧栏宽度" });
      await resize.focus();
      await page.keyboard.press("ArrowRight");
      await expect(resize).toHaveAttribute("aria-valuenow", "196");
      await expect(resize.locator(".workspace-resize-line")).toHaveCSS("opacity", "1");
      await expect(navigation).toHaveCSS("width", `${documentNavWidth + 16}px`);
      await resize.dblclick();
      await expect(navigation).toHaveCSS("width", `${documentNavWidth}px`);
      const collapse = page.getByRole("button", { name: "收起侧栏", exact: true });
      const toggleBounds = (await collapse.boundingBox())!;
      expect(toggleBounds).toMatchObject({ width: 20, height: 20 });
      await expect(collapse.locator("svg")).toHaveCSS("width", "16px");
      await collapse.click();
      await expect(navigation).toHaveCSS("width", `${desktopRailWidth}px`);
      await expect(page.locator(".workspace-sidebar")).toHaveCSS("width", "0px");
      await expect(page.locator(".workspace-sidebar")).toHaveAttribute("aria-hidden", "true");
      expect((await main.boundingBox())!.x).toBe(desktopRailWidth);
      const expand = page.getByRole("button", { name: "展开侧栏", exact: true });
      expect(await expand.boundingBox()).toEqual(toggleBounds);
      await expect(expand).toBeFocused();
      await expand.click();
      await expect(navigation).toHaveCSS("width", `${documentNavWidth}px`);
    } else {
      await expect(navigation).toHaveAttribute("inert", "");
      const opener = page.getByRole("button", { name: "打开主导航", exact: true });
      await opener.click();
      await expect(navigation).toBeVisible();
      await expect(navigation).toHaveCSS("width", "310px");
      const bounds = (await navigation.boundingBox())!;
      expect(bounds.x).toBe(0);
      expect(bounds.y).toBe(0);
      await expect(navigation).toHaveCSS("box-shadow", "none");
      await expect(page.locator(".workspace-content")).toHaveAttribute("inert", "");
      await expect(page.getByRole("button", { name: "关闭主导航", exact: true })).toBeVisible();
      await page.keyboard.press("Escape");
      await expect(navigation).toHaveAttribute("inert", "");
      await expect(opener).toBeFocused();
    }
    expect(await main.evaluate(element => element.scrollWidth <= element.clientWidth)).toBe(true);
  });
}

test("rail keyboard focus and sidebar motion use their owned contracts", async ({ page }) => {
  await installSession(page);
  await page.route("**/api/v1/**", route => route.fulfill({ json: { code: "OK", message: "", request_id: "workspace-focus", data: route.request().url().endsWith("/me") ? user : { items: [], pagination } } }));
  await page.goto("/settings/account");
  await expect(page.getByRole("heading", { name: "个人资料", exact: true })).toBeVisible();
  await page.keyboard.press("Tab");
  await expect(page.getByRole("link", { name: "跳转到主内容" })).toBeFocused();
  await page.keyboard.press("Tab");
  const brand = page.getByRole("button", { name: "切换工作空间", exact: true });
  await expect(brand).toBeFocused();
  await expectVisibleKeyboardFocus(brand);
  await page.getByRole("button", { name: "收起侧栏", exact: true }).click();
  await expect(page.locator(".workspace-shell-grid")).toHaveCSS("transition-property", "grid-template-columns");
  await expect(page.locator(".workspace-shell-grid")).toHaveCSS("transition-duration", `${SIDEBAR_MOTION_DURATION_MS / 1000}s`);
  await expect(page.getByRole("button", { name: "展开侧栏", exact: true })).toBeVisible();
  await page.emulateMedia({ reducedMotion: "reduce" });
  await expect(page.locator(".workspace-shell-grid")).toHaveCSS("transition-property", "none");
  await expect(page.locator(".workspace-route-content")).toHaveCSS("animation-name", "none");
  await expect(page.locator(".workspace-sidebar")).toHaveCSS("transition-property", "none");
  await expect(page.locator(".workspace-menu-toggle")).toHaveCSS("transition-property", "none");
});

test("menu widths are independent and unavailable menus leave only the rail", async ({ page }) => {
  await installSession(page);
  await page.route("**/api/v1/**", route => route.fulfill({ json: {
    code: "OK", message: "", request_id: "menu-scope",
    data: route.request().url().endsWith("/me") ? user : { items: route.request().url().endsWith("/workspaces") ? [workspace] : [], pagination },
  } }));
  await page.goto("/settings/account");
  const resize = page.getByRole("separator", { name: "调整侧栏宽度" });
  await resize.press("ArrowRight");
  await expect(resize).toHaveAttribute("aria-valuenow", "196");
  await page.goto("/documents");
  await expect(resize).toHaveAttribute("aria-valuenow", "180");
  await resize.press("ArrowRight");
  await resize.press("ArrowRight");
  await expect(resize).toHaveAttribute("aria-valuenow", "212");
  await page.goto("/settings/account");
  await expect(resize).toHaveAttribute("aria-valuenow", "196");
  await page.goto("/sites");
  await expect(page.locator("#workspace-main-content h1")).toBeVisible();
  await expect(page.locator(".workspace-main-navigation")).toHaveCSS("width", `${desktopRailWidth}px`);
  await expect(page.locator(".workspace-sidebar, .workspace-menu-toggle")).toHaveCount(0);
  await expect(resize).toHaveCount(0);
});

test("workspace navigation follows live media changes at its compact boundary", async ({ page }) => {
  await installSession(page);
  await page.route("**/api/v1/**", route => route.fulfill({ json: { code: "OK", message: "", request_id: "workspace-responsive", data: route.request().url().endsWith("/me") ? user : { items: [], pagination } } }));
  await page.setViewportSize({ width: 768, height: 900 });
  await page.goto("/settings/account");
  await expect(page.getByRole("heading", { name: "个人资料", exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "收起侧栏", exact: true })).toBeVisible();
  await page.setViewportSize({ width: 767, height: 900 });
  const opener = page.getByRole("button", { name: "打开主导航", exact: true });
  await expect(opener).toBeVisible();
  await opener.click();
  await expect(page.locator(".workspace-main-navigation")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(opener).toBeFocused();
  await page.setViewportSize({ width: 768, height: 900 });
  await expect(page.getByRole("button", { name: "收起侧栏", exact: true })).toBeVisible();
  await expect(opener).toBeHidden();
});

test("sidebar pointer resizing owns document cursor and selection through commit and Escape", async ({ page }) => {
  await installSession(page);
  await page.route("**/api/v1/**", route => route.fulfill({ json: { code: "OK", message: "", request_id: "workspace-pointer-resize", data: route.request().url().endsWith("/me") ? user : { items: [], pagination } } }));
  await page.goto("/settings/account");
  const heading = page.getByRole("heading", { name: "个人资料", exact: true });
  await expect(heading).toBeVisible();
  const html = page.locator("html");
  const initial = await heading.evaluate(element => ({ cursor: getComputedStyle(element).cursor, select: getComputedStyle(element).userSelect }));
  const handle = page.getByRole("separator", { name: "调整侧栏宽度", exact: true });
  const originalWidth = Number(await handle.getAttribute("aria-valuenow"));
  for (const accept of [true, false]) {
    const bounds = (await handle.boundingBox())!;
    await page.mouse.move(bounds.x + bounds.width / 2, bounds.y + bounds.height / 2);
    await page.mouse.down();
    await expect(html).toHaveClass(/workspace-resizing/);
    await expect(html).toHaveCSS("cursor", "col-resize");
    await expect(heading).toHaveCSS("cursor", "col-resize");
    await expect(heading).toHaveCSS("user-select", "none");
    await page.mouse.move(bounds.x + bounds.width / 2 + 16, bounds.y + bounds.height / 2);
    if (!accept) await page.keyboard.press("Escape");
    await page.mouse.up();
    await expect(html).not.toHaveClass(/workspace-resizing/);
    await expect(heading).toHaveCSS("cursor", initial.cursor);
    await expect(heading).toHaveCSS("user-select", initial.select);
    await expect(handle).toHaveAttribute("aria-valuenow", String(originalWidth + 16));
  }
});
