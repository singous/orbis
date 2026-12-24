import { expect, test } from "@playwright/test";
import { board, exampleRows, grid, openGroupedSheet } from "../fixtures/grouped-sheet";

test("returning to a loaded view reuses its records, DOM, selection, fold and scroll position", async ({ page }) => {
  await page.setViewportSize({ width: 1140, height: 480 });
  const reads: string[] = [];
  page.on("request", request => {
    const url = new URL(request.url());
    if (/\/sheets\/[^/]+\/(records|stats)$/.test(url.pathname)) reads.push(url.pathname.split("/").at(-1) + ":" + url.searchParams.get("view") + ":" + (url.searchParams.get("group") ?? "all"));
  });
  const writes = await openGroupedSheet(page);
  // Give the transport a known delay without slowing down the initial document.
  await page.route("**/sheets/*/records?**", async route => {
    await new Promise(resolve => setTimeout(resolve, 250));
    await route.fallback();
  });
  const gridTab = page.getByRole("tab", { name: grid.name });
  const boardTab = page.getByRole("tab", { name: board.name });
  const gridPanel = page.getByRole("grid", { name: "数据表" });
  await gridPanel.getByRole("button", { name: /收起分组 重要紧急/ }).click();
  await gridPanel.locator(".sheet-cell").first().click();
  const gridNode = await gridPanel.elementHandle();
  const initialPosition = await gridPanel.evaluate(el => {
    el.scrollLeft = 140;
    el.scrollTop = 45;
    return { horizontal: el.scrollLeft, vertical: el.scrollTop };
  });
  expect(initialPosition).toEqual({ horizontal: 140, vertical: 45 });
  const lane = page.getByRole("region", { name: "进行中", exact: true });
  const card = lane.getByRole("article").first();
  const switchToBoard = async () => {
    await boardTab.evaluate(tab => (tab as HTMLElement).click());
    await card.waitFor({ state: "visible" });
  };
  await switchToBoard();
  await expect(page.getByRole("button", { name: "8 条记录" })).toBeVisible();
  const boardNode = await card.elementHandle();
  await page.locator(".sheet-board").evaluate(el => { el.scrollLeft = 85; });
  await lane.locator(".sheet-board-cards").evaluate(el => { el.scrollTop = 104; });
  const initialReads = reads.splice(0);
  const groups = initialReads.filter(key => key.startsWith("records:board:"));
  expect(groups).toContain("records:board:doing");
  expect(groups).not.toContain("records:board:all");
  expect(new Set(groups).size).toBe(groups.length);
  await gridTab.click();
  await expect(gridPanel).toBeVisible();
  const gridRestored = await gridPanel.evaluate((el, old) => ({
    sameNode: el === old, horizontal: el.scrollLeft, vertical: el.scrollTop,
    folded: el.querySelector(".sheet-group-heading button")?.getAttribute("aria-expanded"),
    selected: el.querySelector(".sheet-cell.active")?.textContent,
  }), gridNode);
  const timing = await boardTab.evaluate(async tab => {
    const started = performance.now();
    (tab as HTMLElement).click();
    return new Promise<{ ms: number; blankFrames: number }>(resolve => {
      let blankFrames = 0;
      function sample() {
        if (tab.getAttribute("aria-selected") === "true") {
          const hasCard = [...document.querySelectorAll(".sheet-board-card")].some(el => el.getClientRects().length > 0);
          if (hasCard) return resolve({ ms: performance.now() - started, blankFrames });
          blankFrames++;
        }
        if (performance.now() - started > 3000) return resolve({ ms: 3000, blankFrames });
        requestAnimationFrame(sample);
      }
      requestAnimationFrame(sample);
    });
  });
  await expect(card).toBeVisible();
  const boardRestored = await card.evaluate((el, old) => ({
    sameNode: el === old, top: el.closest(".sheet-board-cards")?.scrollTop, left: el.closest(".sheet-board")?.scrollLeft,
  }), boardNode);
  await test.info().attach("view-switch.json", {
    body: JSON.stringify({ initialReads, returnReads: reads, timing, gridRestored, boardRestored }),
    contentType: "application/json",
  });
  expect(gridRestored).toEqual({ sameNode: true, horizontal: 140, vertical: 45, folded: "false", selected: exampleRows[3].values.name });
  expect(boardRestored).toEqual({ sameNode: true, top: 104, left: 85 });
  expect(timing.ms).toBeLessThan(3000);
  expect(timing.blankFrames).toBe(0);
  expect(reads).toEqual([]);
  expect(writes).toEqual([]);
});

for (const width of [1140, 390, 375, 320]) test.describe(`stable view controls at ${width}px`, () => {
  test.use({ hasTouch: width < 768, viewport: { width, height: 800 } });
  test("keeps tabs and tools still during a cold load and a background refresh", async ({ page }) => {
    await openGroupedSheet(page);
    const status = page.locator(".sheet-header-actions .document-save-state");
    const geometry = () => page.evaluate(() => {
      const selectors = [
        ".sheet-view-tabs", '[role="tab"]', '[aria-label="添加视图"]', ".sheet-header-actions",
        ".document-save-state", ".sheet-tools", '[aria-label="添加记录"]', '[aria-label="筛选"]',
        '[aria-label="排序"]', '[aria-label="刷新"]', '[aria-label="搜索记录"]',
      ];
      return selectors.flatMap(selector => [...document.querySelectorAll(selector)].map(el => {
        const { x, y, width, height } = el.getBoundingClientRect();
        return [selector, x, y, width, height];
      }));
    });
    await expect(status).toHaveText("已保存");
    const before = await geometry();
    let release!: () => void;
    let blocked = new Promise<void>(resolve => { release = resolve; });
    await page.route("**/sheets/*/records?**", async route => {
      await blocked;
      await route.fallback();
    });
    await page.getByRole("tab", { name: board.name }).click();
    await expect(status).toHaveText("加载中…");
    const loading = await geometry();
    release();
    const card = page.getByRole("article").first();
    await expect(card).toBeVisible();
    await expect(status).toHaveText("已保存");
    const after = await geometry();
    expect(loading).toEqual(before);
    expect(after).toEqual(before);
    blocked = new Promise<void>(resolve => { release = resolve; });
    const updating = page.waitForRequest("**/sheets/*/records?**");
    await page.getByRole("button", { name: "刷新", exact: true }).click();
    await updating;
    await expect(page.locator('.sheet-board-cards[aria-busy="true"]').first()).toBeVisible();
    await expect(status).toHaveText("已保存");
    await expect(card).toBeVisible();
    expect(await geometry()).toEqual(before);
    release();
    await expect(page.locator('.sheet-board-cards[aria-busy="true"]')).toHaveCount(0);
  });
});

test("hovering a different view warms only its leading groups without navigating or writing", async ({ page }) => {
  const groups: string[] = [];
  page.on("request", request => {
    const url = new URL(request.url());
    if (url.pathname.endsWith("/records") && url.searchParams.get("view") === board.id) {
      groups.push(url.searchParams.get("group") ?? "all");
    }
  });
  const writes = await openGroupedSheet(page);
  expect(groups).toEqual([]);
  const boardTab = page.getByRole("tab", { name: board.name });
  await boardTab.hover();
  await expect.poll(() => groups.length).toBe(3);
  expect(groups.slice().sort()).toEqual(["", "doing", "todo"]);
  await expect(page.getByRole("grid")).toBeVisible();
  await expect(boardTab).toHaveAttribute("aria-selected", "false");
  await boardTab.click();
  await expect(page.getByRole("region", { name: "进行中", exact: true }).getByRole("article").first()).toBeVisible();
  await expect(page.locator(".document-save-state")).toHaveText("已保存");
  expect(groups.filter(group => group === "doing")).toHaveLength(1);
  expect(writes).toEqual([]);
});

test("a hidden board pauses reads, then shows cached cards while updating invalidated records", async ({ page }) => {
  const source = structuredClone(exampleRows);
  const writes = await openGroupedSheet(page, [grid, board], source);
  const boardTab = page.getByRole("tab", { name: board.name });
  await boardTab.click();
  const lane = page.getByRole("region", { name: "进行中", exact: true });
  const title = lane.locator(".sheet-card-title").first();
  await expect(title).toHaveText(exampleRows[0].values.name);
  await expect(page.locator(".document-save-state")).toHaveText("已保存");
  await page.getByRole("tab", { name: grid.name }).click();
  await expect(page.getByRole("grid")).toBeVisible();

  let release!: () => void;
  const blocked = new Promise<void>(resolve => { release = resolve; });
  const requests: string[] = [];
  await page.route("**/sheets/*/records?**", async route => {
    const group = new URL(route.request().url()).searchParams.get("group");
    if (group !== null) {
      requests.push(group);
      await blocked;
    }
    await route.fallback();
  });
  try {
    source[0].values.name = "财务报告已更新";
    source[0].version++;
    await page.getByRole("button", { name: "刷新", exact: true }).click();
    await expect(page.getByRole("grid")).toContainText("财务报告已更新");
    expect(requests).toEqual([]);
    await boardTab.click();
    await expect.poll(() => requests).toContain("doing");
    await expect(title).toHaveText(exampleRows[0].values.name);
    await expect(page.locator(".document-save-state")).toHaveText("已保存");
  } finally {
    release();
  }
  await expect(title).toHaveText("财务报告已更新");
  expect(writes).toEqual([]);
});

test("independent grid views retain their own state, with only the last three panels kept", async ({ page }) => {
  const views = [grid, ...[2, 3, 4].map(index => ({ ...grid, id: "view-" + index, name: "任务 " + index }))];
  await openGroupedSheet(page, views);
  const initialHistory = await page.evaluate(() => history.length);
  const open = async (index: number) => {
    const tab = page.getByRole("tab", { name: views[index].name });
    await tab.click();
    await expect(tab).toHaveAttribute("aria-selected", "true");
    await expect(page.getByRole("grid").locator(".sheet-grid-row").first()).toBeVisible();
    await expect(page.getByRole("grid")).toHaveCount(1);
  };
  const first = await page.getByRole("grid").elementHandle();
  const fold = page.getByRole("grid").locator(".sheet-group-heading button").first();
  await fold.click();
  await open(1);
  const second = await page.getByRole("grid").elementHandle();
  await expect(fold).toHaveAttribute("aria-expanded", "true");
  await open(2);
  await open(0);
  await expect(fold).toHaveAttribute("aria-expanded", "false");
  await open(3);
  await expect(page.locator(".sheet-grid-scroll")).toHaveCount(3);
  expect(await first!.evaluate(el => el.isConnected)).toBe(true);
  expect(await second!.evaluate(el => el.isConnected)).toBe(false);
  expect(await page.evaluate(() => history.length)).toBe(initialHistory + 4);
  await page.goBack();
  await expect(page.getByRole("tab", { name: grid.name })).toHaveAttribute("aria-selected", "true");
  await expect(fold).toHaveAttribute("aria-expanded", "false");
});

test("reselecting the current tab cancels a pending switch without cancelling the cell save", async ({ page }) => {
  const writes = await openGroupedSheet(page);
  const history = await page.evaluate(() => window.history.length);
  const active = page.getByRole("tab", { name: grid.name });
  const other = page.getByRole("tab", { name: board.name });
  const cell = page.getByRole("grid").getByRole("gridcell").filter({ hasText: exampleRows[0].values.name }).first();
  await cell.dblclick();
  await page.getByRole("textbox", { name: "任务描述", exact: true }).fill("准备报告");
  let release!: () => void;
  const pending = new Promise<void>(resolve => { release = resolve; });
  await page.route("**/sheets/*/changes", async route => { await pending; await route.fallback(); });
  try {
    await other.click();
    await expect(page.locator(".document-save-state")).toHaveText("保存中…");
    await active.click();
  } finally {
    release();
  }
  await expect(page.locator(".document-save-state")).toHaveText("已保存");
  await expect(active).toHaveAttribute("aria-selected", "true");
  expect(await page.evaluate(() => window.history.length)).toBe(history);
  expect(writes).toHaveLength(1);
  await other.click();
  await expect(other).toHaveAttribute("aria-selected", "true");
  expect(writes).toHaveLength(1);
});

test("a retained panel never displays rows from a different search", async ({ page }) => {
  const writes = await openGroupedSheet(page);
  const boardTab = page.getByRole("tab", { name: board.name });
  const gridTab = page.getByRole("tab", { name: grid.name });
  await boardTab.click();
  await expect(page.getByRole("article").filter({ hasText: exampleRows[0].values.name })).toBeVisible();
  await gridTab.click();
  const search = page.getByRole("textbox", { name: "搜索记录" });
  await search.fill("春季");
  await expect(page.getByRole("grid").locator(".sheet-grid-row")).toHaveCount(1);
  let release!: () => void;
  const pending = new Promise<void>(resolve => { release = resolve; });
  await page.route("**/sheets/*/records?**", async route => {
    await pending;
    await route.fallback();
  });
  try {
    await boardTab.click();
    await expect(boardTab).toHaveAttribute("aria-selected", "true");
    const lane = page.getByRole("region", { name: "待开始", exact: true });
    await expect(lane).toBeVisible();
    await expect(lane.locator(".sheet-board-cards")).toHaveAttribute("aria-busy", "true");
    await expect(page.getByRole("article")).toHaveCount(0);
  } finally {
    release();
  }
  await expect(page.getByRole("article")).toHaveCount(1);
  await expect(page.getByRole("article")).toContainText("春季");
  await gridTab.click();
  await expect(page.getByRole("grid").locator(".sheet-grid-row")).toHaveCount(1);
  await expect(search).toHaveValue("春季");
  expect(writes).toEqual([]);
});
