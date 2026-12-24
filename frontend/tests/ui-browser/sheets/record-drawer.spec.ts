import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";
import { board, exampleRows, grid, openGroupedSheet } from "../fixtures/grouped-sheet";

for (const width of [1280, 390]) test.describe(`record drawer at ${width}px`, () => {
  test.use({ viewport: { width, height: 740 }, hasTouch: width === 390 });
  test("opens at the right edge from grid and board, leaves the table in place and returns focus", async ({ page }, info) => {
    if (width === 390) await page.addInitScript(() => localStorage.setItem("orbis.appearance", "dark"));
    const writes = await openGroupedSheet(page);
    const panel = page.getByRole("dialog", { name: "记录详情", exact: true });
    const gridRoot = page.getByRole("grid");
    const inspect = gridRoot.getByRole("button", { name: "查看记录 1", exact: true }).first();
    const gridNode = await gridRoot.elementHandle();
    const original = await gridRoot.boundingBox();
    await inspect.click();
    await expect(panel).toBeVisible();
    await expect(panel).toHaveAttribute("data-slot", "sheet-content");
    await expect(panel).toHaveAttribute("data-side", "right");
    await expect(panel).toContainText(exampleRows[0].values.name);
    await expect(panel).toContainText(exampleRows[0].values.summary);
    await expect(panel).toContainText("陈雨");
    await expect(panel).toContainText("重要紧急");
    await expect.poll(async () => {
      const box = (await panel.boundingBox())!;
      return Math.abs(box.x + box.width - width);
    }).toBeLessThan(1);
    const box = (await panel.boundingBox())!;
    expect(box.height).toBe(740);
    expect(box.width).toBeLessThanOrEqual(Math.min(520, width));
    if (width === 390) expect(box.width).toBe(width);
    expect(await panel.evaluate(el => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
    expect(await gridNode!.boundingBox()).toEqual(original);
    await page.screenshot({ path: info.outputPath("detail.png"), animations: "disabled" });
    if (width === 1280) expect((await new AxeBuilder({ page }).include(".sheet-record-panel").analyze()).violations).toEqual([]);
    await page.keyboard.press("Escape");
    await expect(panel).toHaveCount(0);
    await expect(inspect).toBeFocused();
    await gridRoot.locator(".sheet-cell").first().click();
    await gridRoot.press("Space");
    await expect(panel).toContainText(exampleRows[0].values.name);
    await panel.getByRole("button", { name: "关闭记录详情" }).click();
    await expect(gridRoot).toBeFocused();
    await expect(gridRoot.locator(".sheet-cell.active")).toHaveText(exampleRows[0].values.name);
    await page.getByRole("tab", { name: board.name }).click();
    const card = page.getByRole("region", { name: "待开始", exact: true }).getByRole("article").first();
    const open = card.getByRole("button", { name: "查看记录详情" });
    await open.click();
    await expect(panel).toContainText(exampleRows[2].values.name);
    await expect(panel).toContainText("周宁");
    await expect(panel).toContainText("待开始");
    if (width > 480) await page.mouse.click(20, 380);
    else await panel.getByRole("button", { name: "关闭记录详情" }).click();
    await expect(panel).toHaveCount(0);
    await expect(open).toBeFocused();
    expect(writes).toEqual([]);
  });
});

for (const reduced of [false, true]) test(`sheet motion respects reduced motion = ${reduced}`, async ({ page }, info) => {
  await page.emulateMedia({ reducedMotion: reduced ? "reduce" : "no-preference" });
  await openGroupedSheet(page);
  const gridTab = page.getByRole("tab", { name: grid.name });
  const boardTab = page.getByRole("tab", { name: board.name });
  const sample = await page.evaluateHandle(() => {
    const frames: Array<{ x: number; anchor: number; panel: boolean; drawer: number | null; shade: number | null; closing: boolean }> = [];
    let running = true;
    function track() {
      const selected = document.querySelector('[role="tab"][aria-selected="true"]');
      const bg = selected?.querySelector('[data-slot="tabs-surface"]');
      const drawer = document.querySelector('[data-slot="sheet-content"]');
      const shade = document.querySelector('[data-slot="sheet-overlay"]');
      if (selected && bg) frames.push({
        x: bg.getBoundingClientRect().left,
        anchor: selected.getBoundingClientRect().left,
        panel: Array.from(document.querySelectorAll(".sheet-board,.sheet-grid-scroll")).some(el => el.getAnimations().length > 0),
        drawer: drawer ? drawer.getBoundingClientRect().left : null,
        shade: shade ? Number(getComputedStyle(shade).opacity) : null,
        closing: !!drawer?.hasAttribute("data-ending-style"),
      });
      if (running) requestAnimationFrame(track);
    }
    track();
    return () => { running = false; return frames; };
  });
  await boardTab.click();
  await expect(page.getByRole("article").first()).toBeVisible();
  const opener = page.getByRole("button", { name: "查看记录详情" }).first();
  await opener.click();
  const drawer = page.getByRole("dialog", { name: "记录详情" });
  await expect(drawer).toBeVisible();
  const edge = page.viewportSize()!.width - (await drawer.boundingBox())!.width;
  await expect.poll(async () => (await drawer.boundingBox())?.x).toBeCloseTo(edge, 0);
  await page.keyboard.press("Escape");
  await expect(drawer).toHaveCount(0);
  await expect(opener).toBeFocused();
  const frames = await sample.evaluate(stop => stop());
  await info.attach("tab-motion.json", { body: JSON.stringify(frames), contentType: "application/json" });
  const intermediate = frames.filter(frame => frame.drawer !== null && frame.drawer > edge + 0.5 && frame.drawer < page.viewportSize()!.width - 1);
  expect(frames.some(frame => Math.abs(frame.x - frame.anchor) > 0.5)).toBe(!reduced);
  expect(frames.some(frame => frame.panel)).toBe(!reduced);
  expect(intermediate.some(frame => !frame.closing)).toBe(!reduced);
  expect(intermediate.some(frame => frame.closing)).toBe(!reduced);
  expect(frames.some(frame => frame.shade !== null && frame.shade > 0 && frame.shade < 1)).toBe(!reduced);
  await boardTab.press("ArrowLeft");
  await expect(gridTab).toHaveAttribute("aria-selected", "true");
  await expect(gridTab).toBeFocused();
});

test("record details wrap long values and keep the close button above the scroller", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 540 });
  const source = structuredClone(exampleRows);
  source[0].values.summary = "a-very-long-unbroken-value".repeat(160);
  await openGroupedSheet(page, [grid, board], source);
  await page.getByRole("button", { name: "查看记录 1", exact: true }).first().click();
  const panel = page.getByRole("dialog", { name: "记录详情", exact: true });
  const close = panel.getByRole("button", { name: "关闭记录详情" });
  const body = panel.locator("dl");
  await expect(close).toBeInViewport();
  expect(await body.evaluate(el => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
  await body.evaluate(el => { el.scrollTop = el.scrollHeight; });
  expect(await body.evaluate(el => el.scrollTop)).toBeGreaterThan(100);
  await expect(panel.getByText("重要紧急", { exact: true })).toBeInViewport();
  await expect(close).toBeInViewport();
  await close.click();
  await expect(panel).toHaveCount(0);
});
