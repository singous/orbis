import { expect, test } from "@playwright/test";
import { desktopRailWidth, documentNavWidth } from "../../e2e/helpers/workspace-rendering";
import { appendFileSync } from "node:fs";
import { expectNoContinuingMotion, expectVisibleKeyboardFocus } from "../fixtures/media";
import { installSession, pagination, user, workspace } from "../fixtures/session";

for (const theme of ["light", "dark"]) test(`navigation icons keep native control hit targets and current-page semantics in ${theme}`, async ({ page }) => {
  await installSession(page);
  await page.addInitScript(theme => localStorage.setItem("orbis.appearance", theme), theme);
  await page.route("**/api/v1/**", route => {
    const path = new URL(route.request().url()).pathname;
    const data = path === "/api/v1/me" ? user : path === "/api/v1/workspaces" ? { items: [workspace], pagination } : { items: [], pagination };
    return route.fulfill({ json: { code: "OK", message: "", request_id: "navigation-icons", data } });
  });
  await page.goto("/documents");
  await expect(page.getByRole("heading", { name: "我的文档", exact: true })).toBeVisible();
  const rail = page.getByRole("navigation", { name: "业务板块", exact: true });
  if (theme === "light") {
    await expect(rail).toHaveCSS("background-color", "rgb(255, 255, 255)");
    const documents = rail.getByRole("link", { name: "在线文档" });
    await documents.hover();
    await expect(documents).toHaveCSS("background-color", "rgb(242, 244, 247)");
  }
  const container = page.getByRole("complementary", { name: "应用导航" });
  await expect(rail).toHaveCSS("width", "44px");
  await expect(rail).toHaveCSS("padding", "4px");
  await expect(rail.getByRole("link", { name: "在线文档" })).toHaveCSS("width", "36px");
  await expect(rail.getByRole("link", { name: "首页" }).locator("svg")).toHaveCSS("width", "18px");
  await expect(container.locator(".workspace-switcher-rail-trigger svg")).toHaveCSS("width", "26px");
  await expect(container.locator(".workspace-user-trigger .workspace-user-avatar")).toHaveCSS("width", "28px");
  expect(await container.evaluate(element => element.scrollWidth <= element.clientWidth)).toBe(true);
  const menu = page.getByRole("navigation", { name: "文档导航", exact: true });
  const home = rail.getByRole("link", { name: "首页", exact: true });
  await expect(menu.getByRole("link", { name: "首页", exact: true })).toHaveCount(0);
  await expect(rail.getByRole("link", { name: "在线文档" })).toHaveAttribute("aria-current", "page");
  await expect(home).not.toHaveAttribute("aria-current");
  await home.focus();
  await home.evaluate(element => Promise.all(element.getAnimations().map(animation => animation.finished)));
  await expectVisibleKeyboardFocus(home);
  await expect(page.getByRole("tooltip")).toHaveText("首页");
  await page.keyboard.press("Enter");
  await expect(page.getByRole("heading", { name: "首页", exact: true })).toBeVisible();
  await expect(home).toHaveAttribute("aria-current", "page");
  await expect(menu).toHaveCount(0);
  await expect(page.locator(".workspace-main-navigation")).toHaveCSS("width", `${desktopRailWidth}px`);
  await expect(page.locator(".workspace-sidebar, .workspace-menu-toggle")).toHaveCount(0);
  await expect(rail.getByRole("link")).toHaveText(["", "", "", ""]);
  await expect(rail.getByRole("link").first()).toHaveAccessibleName("首页");
  await expect(rail.getByRole("link", { name: "在线文档" })).not.toHaveAttribute("aria-current");
  const values = await rail.locator("a").evaluateAll(links => links.map(link => {
    const box = link.getBoundingClientRect();
    const icon = link.querySelector("svg");
    return { href: link.getAttribute("href"), width: box.width, height: box.height, icon: icon ? { width: icon.getBoundingClientRect().width, height: icon.getBoundingClientRect().height, pointerEvents: getComputedStyle(icon).pointerEvents } : null };
  }));
  expect(values.length).toBeGreaterThan(1);
  for (const value of values) {
    expect(value.width).toBeGreaterThanOrEqual(24);
    expect(value.height).toBeGreaterThanOrEqual(24);
    expect(value.icon).not.toBeNull();
    expect(value.icon!.width).toBeGreaterThan(0);
    expect(value.icon!.height).toBeGreaterThan(0);
    expect(value.icon!.width).toBeLessThanOrEqual(value.width);
    expect(value.icon!.height).toBeLessThanOrEqual(value.height);
    expect(value.icon!.pointerEvents).toBe("none");
  }
  await page.emulateMedia({ reducedMotion: "reduce" });
  await home.hover();
  await expect(page.getByRole("tooltip")).toHaveText("首页");
  await expectNoContinuingMotion(rail);
  await rail.getByRole("link", { name: "在线文档" }).hover();
  await expect(page.getByRole("tooltip")).toHaveText("文档");
  await rail.getByRole("link", { name: "在线文档" }).click();
  await expect(menu.getByRole("link", { name: "开始" })).toBeVisible();
  await expect(page.locator(".workspace-main-navigation")).toHaveCSS("width", `${documentNavWidth}px`);
  const bot = rail.getByRole("link", { name: "Bot", exact: true });
  await bot.hover();
  await expect(page.getByRole("tooltip").filter({ hasText: "Bot" })).toBeVisible();
  await bot.focus();
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/\/bots$/);
  await expect(bot).toHaveAttribute("aria-current", "page");
  await bot.focus();
  await page.keyboard.press("Tab");
  await expect(rail.getByRole("button", { name: "资产库" })).toBeFocused();
  await expect(page.getByRole("tooltip").filter({ hasText: "资产库 · 暂未开放" })).toBeVisible();
  if (process.env.ORBIS_ICON_EVIDENCE) appendFileSync(process.env.ORBIS_ICON_EVIDENCE, JSON.stringify({ theme, values }) + "\n");
});
