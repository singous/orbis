import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";
import { installSession, user, workspace } from "../fixtures/session";
import { expectNoContinuingMotion, expectVisibleKeyboardFocus } from "../fixtures/media";
import { settleNativeEditorSelection } from "../../e2e/helpers/editor-selection";
import { documentNavWidth } from "../../e2e/helpers/workspace-rendering";

const now = Date.parse("2026-11-01T00:00:00Z");
const tag = { id: "00000000-0000-4000-8000-000000000010", name: "设计", version: 3, count: 1, created_at_ms: 1, updated_at_ms: 1 };
const note = { id: "00000000-0000-4000-8000-000000000011", workspace_id: workspace.id, owner_id: user.id, version: 4, blocks: [{ id: "00000000-0000-4000-8000-000000000012", type: "paragraph", props: {}, content: [{ text: "保留原记录", marks: [], href: null }], children: [] }], tag_ids: [tag.id], is_pinned: true, created_at_ms: now, updated_at_ms: now, deleted_at_ms: null };
const pageData = (items: unknown[]) => ({ items, pagination: { page: 1, page_size: 20, total: items.length } });

test.beforeEach(async ({ page }) => {
  await installSession(page);
  await page.route("**/api/v1/**", async route => {
    const path = new URL(route.request().url()).pathname;
    let data: unknown = pageData([]);
    if (path.endsWith("/quick-notes/summary")) data = { total: 1, untagged: 0, deleted: 0 };
    else if (path.endsWith("/quick-note-tags")) data = pageData([tag]);
    else if (path.endsWith("/quick-notes")) data = pageData([note]);
    else if (path === "/api/v1/me") data = user;
    await route.fulfill({ json: { code: "OK", message: "", request_id: "quick-notes-ui", data } });
  });
});

for (const theme of ["light", "dark"]) for (const width of [1280, 390]) {
  test(`quick notes ${theme} at ${width}px retains editor and record geometry`, async ({ page }) => {
    await page.addInitScript(theme => localStorage.setItem("orbis.appearance", theme), theme);
    await page.setViewportSize({ width, height: 900 });
    await page.goto("/documents/quick-notes");
    const composer = page.getByRole("region", { name: "快速记录", exact: true });
    const records = page.getByRole("region", { name: "历史记录", exact: true });
    await expect(records.getByRole("article", { name: "随手记记录" })).toHaveCount(1);
    await expect(composer.locator(".tiptap")).toHaveCSS("min-height", width === 1280 ? "320px" : "220px");
    await expect(composer.locator(".tiptap")).toHaveCSS("padding", width === 1280 ? "16px 24px" : "16px");
    expect((await composer.locator(".quick-note-tools button").first().boundingBox())!.width).toBeGreaterThanOrEqual(24);
    await expect(composer).toHaveCSS("position", width === 1280 ? "sticky" : "static");
    await composer.getByRole("button", { name: "插入图片", exact: true }).focus();
    await page.keyboard.press("ArrowRight");
    await expect(composer.getByRole("button", { name: "待办清单", exact: true })).toBeFocused();
    expect(await page.locator(".quick-notes-page").evaluate(element => element.scrollWidth <= element.clientWidth)).toBe(true);
    expect((await new AxeBuilder({ page }).include(".quick-notes-page").analyze()).violations).toEqual([]);
    await page.getByRole("button", { name: "卡片视图", exact: true }).click();
    await expect(page.getByRole("button", { name: "卡片视图", exact: true })).toHaveAttribute("aria-pressed", "true");
    await composer.getByRole("button", { name: "展开编辑区", exact: true }).click();
    await expect(records).toBeHidden();
    await expect(composer.locator(".tiptap")).toHaveCSS("min-height", "520px");
    await expect(composer.locator(".tiptap")).toHaveCSS("max-height", "none");
    await page.keyboard.press("Escape");
    await expect(records).toBeVisible();
    await expect(composer.locator(".tiptap")).toHaveCSS("min-height", width === 1280 ? "320px" : "220px");
    await records.getByRole("button", { name: "编辑记录", exact: true }).click();
    const editing = page.getByRole("dialog", { name: "编辑随手记", exact: true });
    await expect(editing.getByRole("textbox", { name: "随手记正文" })).toHaveText("保留原记录");
    await expect(editing.locator(".quick-note-composer")).toHaveCSS("position", "static");
    await expect(editing.locator(".quick-note-composer-heading")).toBeHidden();
    await editing.evaluate(element => Promise.all(element.getAnimations({ subtree: true }).map(animation => animation.finished)));
    expect((await new AxeBuilder({ page }).include(".quick-note-edit-dialog").analyze()).violations).toEqual([]);
    await page.keyboard.press("Escape");
    await expect(editing).toBeHidden();
  });
}

test("note cards share the raised hover and focus treatment and use blue tag chips", async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem("orbis.appearance", "light"));
  await page.goto("/documents/quick-notes");
  const card = page.getByRole("article", { name: "随手记记录" });
  await expect(page.locator(".workspace-content")).toHaveCSS("background-color", "rgb(242, 244, 247)");
  await expect(page.locator(".quick-note-composer")).toHaveCSS("background-color", "rgb(252, 252, 253)");
  const composer = page.getByRole("region", { name: "快速记录" });
  await expect(composer).not.toContainText("仅自己可见");
  await expect(composer).not.toContainText("⌘ / Ctrl + Enter");
  const chip = card.getByText(tag.name, { exact: true });
  await expect(chip).toHaveCSS("background-color", "rgb(232, 238, 251)");
  await expect(chip).toHaveCSS("color", "rgb(27, 93, 220)");
  await expect(card).toHaveCSS("background-color", "rgb(252, 252, 253)");
  await page.evaluate(() => document.fonts.ready);
  const initial = await card.boundingBox();
  const shadow = await card.evaluate(element => getComputedStyle(element).boxShadow);
  expect(shadow).not.toBe("none");
  await card.hover();
  await expect(card).toHaveCSS("background-color", "rgb(255, 255, 255)");
  await expect(card).not.toHaveCSS("box-shadow", shadow);
  expect(await card.boundingBox()).toEqual(initial);
  await card.getByRole("button").first().focus();
  await page.mouse.move(0, 0);
  await expect(card).toHaveCSS("background-color", "rgb(255, 255, 255)");
  await page.getByRole("button", { name: "卡片视图", exact: true }).focus();
  await expect(card).toHaveCSS("box-shadow", shadow);
});

test("only the record list scrolls on desktop while controls and the composer stay in place", async ({ page }) => {
  const records = Array.from({ length: 12 }, (_, index) => ({
    ...note, id: `00000000-0000-4000-8000-${String(30 + index).padStart(12, "0")}`,
  }));
  await page.setViewportSize({ width: 1410, height: 978 });
  await page.route(url => url.pathname.endsWith("/quick-notes") && url.pathname.includes("/api/"), route =>
    route.fulfill({ json: { code: "OK", message: "", request_id: "scroll", data: pageData(records) } }));
  await page.goto("/documents/quick-notes");
  const cards = page.getByRole("article", { name: "随手记记录" });
  await expect(cards).toHaveCount(records.length);
  await page.evaluate(() => document.fonts.ready);
  const sort = page.getByRole("combobox", { name: "记录排序", exact: true });
  const gap = await sort.evaluate(button => {
    const label = button.querySelector('[data-slot="select-value"]')!.getBoundingClientRect();
    const arrow = button.querySelector("svg")!.getBoundingClientRect();
    return arrow.left - label.right;
  });
  expect(gap).toBeGreaterThan(0);
  expect(gap).toBeLessThanOrEqual(8);
  await expect(page.getByRole("button", { name: "查看回收站" })).toHaveText("回收站");
  const still = page.locator(".quick-notes-heading, .quick-note-composer, .quick-notes-filters, .quick-notes-tag-filters");
  const tops = () => still.evaluateAll(elements => elements.map(element => element.getBoundingClientRect().top));
  const before = await tops();
  const list = page.locator(".quick-notes-scroll");
  const firstTop = (await cards.first().boundingBox())!.y;
  await list.hover();
  await page.mouse.wheel(0, 380);
  await expect.poll(() => list.evaluate(el => el.scrollTop)).toBeGreaterThan(0);
  expect((await cards.first().boundingBox())!.y).toBeLessThan(firstTop);
  expect(await tops()).toEqual(before);
  expect(await page.locator(".workspace-content").evaluate(el => el.scrollTop)).toBe(0);
  await page.getByRole("button", { name: "卡片视图", exact: true }).click();
  await list.hover();
  await page.mouse.wheel(0, 2400);
  await expect(cards.last()).toBeInViewport();
  expect(await tops()).toEqual(before);
});

test("trash filters reflect deleted notes across pages, including restoration of the last tagged note", async ({ page }) => {
  const other = { ...tag, id: "00000000-0000-4000-8000-000000000099", name: "仅正常记录", count: 5, deleted_count: 0 };
  const deleted = Array.from({ length: 21 }, (_, index) => ({
    ...note, id: `00000000-0000-4000-8000-${String(40 + index).padStart(12, "0")}`,
    deleted_at_ms: now, tag_ids: index === 20 ? [tag.id] : [],
  }));
  await page.route("**/api/v1/**", async route => {
    const { pathname, searchParams } = new URL(route.request().url());
    const reply = (data: unknown) => route.fulfill({ json: { code: "OK", message: "", request_id: "trash", data } });
    if (pathname.endsWith("/quick-note-tags")) return reply(pageData([{ ...tag, count: 0, deleted_count: deleted.filter(n => n.tag_ids.includes(tag.id)).length }, other]));
    if (pathname.endsWith("/quick-notes/summary")) return reply({ deleted: deleted.length, total: 1, untagged: 0 });
    if (route.request().method() === "PATCH" && pathname.endsWith(deleted.at(-1)!.id)) {
      expect(route.request().postDataJSON().is_deleted).toBe(false);
      return reply({ ...deleted.pop(), deleted_at_ms: null });
    }
    if (!pathname.endsWith("/quick-notes") || searchParams.get("deleted") !== "true") return route.fallback();
    const pageNumber = Number(searchParams.get("page"));
    const pageSize = Number(searchParams.get("page_size"));
    const id = searchParams.get("tag_id");
    const items = id ? deleted.filter(record => record.tag_ids.includes(id)) : deleted;
    return reply({ items: items.slice((pageNumber - 1) * pageSize, pageNumber * pageSize),
      pagination: { page: pageNumber, page_size: pageSize, total: items.length } });
  });
  await page.goto("/documents/quick-notes");
  const filters = page.getByRole("group", { name: "按标签筛选" });
  await page.getByRole("button", { name: "查看回收站" }).click();
  await expect(filters.getByRole("button")).toHaveText(["全部 (21)", "设计 (1)"]);
  await expect(page.getByRole("button", { name: "管理标签", exact: true })).toHaveCount(0);
  await expect(page.getByRole("article", { name: "随手记记录" })).toHaveCount(20);
  await filters.getByRole("button", { name: "设计 (1)" }).click();
  const restore = page.getByRole("button", { name: "恢复记录", exact: true });
  await expect(restore).toHaveCount(1);
  await expect(filters.getByRole("button", { name: "设计 (1)" })).toHaveAttribute("aria-pressed", "true");
  await restore.click();
  await expect(filters.getByRole("button")).toHaveText(["全部 (20)"]);
  await expect(filters.getByRole("button")).toHaveAttribute("aria-pressed", "true");
  await expect(restore).toHaveCount(20);
  await page.getByRole("button", { name: "返回全部记录" }).click();
  await expect(filters.getByRole("button", { name: "仅正常记录 (5)" })).toBeVisible();
});

test("large trash uses one aggregated tag response across pages and sort orders", async ({ page }) => {
  const requests: string[] = [];
  let tagRequests = 0;
  const tags = Array.from({ length: 100 }, (_, index) => ({
    ...tag, id: `00000000-0000-4000-8000-${String(100 + index).padStart(12, "0")}`,
    name: `标签${index}`, count: 1, deleted_count: 0,
  }));
  tags[99].deleted_count = 2;
  await page.route("**/api/v1/**", async route => {
    const { pathname, searchParams } = new URL(route.request().url());
    const reply = (data: unknown) => route.fulfill({ json: { code: "OK", message: "", request_id: "trash-aggregate", data } });
    if (pathname.endsWith("/quick-note-tags")) {
      tagRequests++;
      return reply({ items: tags, pagination: { page: 1, page_size: 100, total: tags.length } });
    }
    if (pathname.endsWith("/quick-notes/summary")) return reply({ deleted: 2001, total: 1, untagged: 0 });
    if (!pathname.endsWith("/quick-notes") || searchParams.get("deleted") !== "true") return route.fallback();
    const selected = searchParams.get("tag_id");
    requests.push([searchParams.get("sort"), searchParams.get("page"), searchParams.get("page_size"), selected ?? "all"].join("/"));
    return reply({ items: [{ ...note, deleted_at_ms: now, tag_ids: selected ? [selected] : [] }],
      pagination: { page: 1, page_size: 20, total: selected ? 2 : 2001 } });
  });
  await page.goto("/documents/quick-notes");
  await expect(page.getByRole("group", { name: "按标签筛选" }).getByRole("button")).toHaveCount(101);
  const initialTagRequests = tagRequests;
  await page.getByRole("button", { name: "查看回收站" }).click();
  const filters = page.getByRole("group", { name: "按标签筛选" });
  await expect(filters.getByRole("button")).toHaveText(["全部 (2001)", "标签99 (2)"]);
  await page.getByRole("combobox", { name: "记录排序" }).click();
  await page.getByRole("option", { name: "最近创建" }).click();
  await expect.poll(() => requests).toEqual(["updated/1/20/all", "created/1/20/all"]);
  await filters.getByRole("button", { name: "标签99 (2)" }).click();
  await expect(page.getByRole("article", { name: "随手记记录" }).getByText("标签99", { exact: true })).toBeVisible();
  expect(requests).toEqual(["updated/1/20/all", "created/1/20/all", `created/1/20/${tags[99].id}`]);
  expect(tagRequests).toBe(initialTagRequests);
});

test("deleting the current tag restores All without clearing the search or sort order", async ({ page }) => {
  let removed = false;
  let lastQuery = new URLSearchParams();
  await page.route("**/api/v1/**", async route => {
    const { pathname, searchParams } = new URL(route.request().url());
    const reply = (data: unknown) => route.fulfill({ json: { code: "OK", message: "", request_id: "remove-filter", data } });
    if (pathname.endsWith(`/quick-note-tags/${tag.id}`) && route.request().method() === "DELETE") {
      removed = true;
      return reply(null);
    }
    if (pathname.endsWith("/quick-note-tags")) return reply(pageData(removed ? [] : [tag]));
    if (!pathname.endsWith("/quick-notes")) return route.fallback();
    lastQuery = searchParams;
    return reply(pageData(removed && searchParams.has("tag_id") ? [] : [{ ...note, tag_ids: removed ? [] : [tag.id] }]));
  });
  await page.goto("/documents/quick-notes");
  const filters = page.getByRole("group", { name: "按标签筛选" });
  await page.getByRole("textbox", { name: "搜索随手记" }).fill("记录");
  await expect.poll(() => lastQuery.get("q")).toBe("记录");
  await page.getByRole("combobox", { name: "记录排序" }).click();
  await page.getByRole("option", { name: "最近创建" }).click();
  await filters.getByRole("button", { name: "设计 (1)" }).click();
  await expect.poll(() => lastQuery.get("tag_id")).toBe(tag.id);
  await page.getByRole("button", { name: "管理标签", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "管理标签" });
  await dialog.getByRole("button", { name: "删除标签 设计" }).click();
  await dialog.getByRole("button", { name: "确认删除标签" }).click();
  await expect(dialog.getByRole("button", { name: "删除标签 设计" })).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(filters.getByRole("button")).toHaveCount(1);
  await expect(filters.getByRole("button", { name: "全部 (1)" })).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByRole("article", { name: "随手记记录" })).toHaveCount(1);
  await expect.poll(() => lastQuery.has("tag_id")).toBe(false);
  expect(lastQuery.get("q")).toBe("记录");
  expect(lastQuery.get("sort")).toBe("created");
});

test("view selection keeps the accent when hovering the other control", async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem("orbis.appearance", "light"));
  await page.goto("/documents/quick-notes");
  const list = page.getByRole("button", { name: "列表视图", exact: true });
  const cards = page.getByRole("button", { name: "卡片视图", exact: true });
  for (const [active, other] of [[list, cards], [cards, list]]) {
    await active.click();
    await other.hover();
    await expect(active).toHaveAttribute("aria-pressed", "true");
    await expect(active).toHaveCSS("color", "rgb(27, 93, 220)");
    await expect(other).toHaveCSS("color", "rgb(16, 17, 21)");
    await expect(other).toHaveCSS("background-color", "rgb(231, 234, 239)");
  }
});

test("resizing the sidebar changes the note layout without losing draft or filter", async ({ page }) => {
  await page.setViewportSize({ width: 1200, height: 900 });
  await page.goto("/documents/quick-notes");
  const resize = page.getByRole("separator", { name: "调整侧栏宽度" });
  const editor = page.getByRole("textbox", { name: "随手记正文" });
  const selected = page.getByRole("button", { name: "设计 (1)" });
  const grid = page.locator(".quick-notes-layout");
  const columns = () => grid.evaluate(element => getComputedStyle(element).gridTemplateColumns.split(" ").length);
  await editor.fill("保留我的草稿");
  await selected.click();
  await expect.poll(columns).toBe(2);
  await resize.press("End");
  await expect.poll(columns).toBe(1);
  await expect(editor).toHaveCSS("min-height", "220px");
  await expect(page.locator(".quick-notes-scroll")).toHaveCSS("overflow-y", "visible");
  await resize.press("Home");
  await expect.poll(columns).toBe(2);
  await expect(editor).toHaveCSS("min-height", "320px");
  await expect(page.locator(".quick-notes-scroll")).toHaveCSS("overflow-y", "auto");
  await expect(editor).toHaveText("保留我的草稿");
  await expect(selected).toHaveAttribute("aria-pressed", "true");
});

test("quick note expansion overrides compact heights at inclusive responsive boundaries", async ({ page }) => {
  await page.goto("/documents/quick-notes");
  const composer = page.getByRole("region", { name: "快速记录", exact: true });
  const editor = composer.getByRole("textbox", { name: "随手记正文", exact: true });
  const records = page.getByRole("region", { name: "历史记录", exact: true });
  await editor.fill("调整宽度和展开时保留草稿");
  const twoColumnWidth = 849;
  for (const width of [documentNavWidth + twoColumnWidth, documentNavWidth + twoColumnWidth - 1, 651, 650, 390]) {
    await page.setViewportSize({ width, height: 900 });
    const contentWidth = width <= 768 ? width : width - documentNavWidth;
    await expect(page.locator(".workspace-main-area")).toHaveCSS("width", `${contentWidth}px`);
    const compact = contentWidth < twoColumnWidth;
    const minimum = compact ? "220px" : "320px";
    const maximum = compact ? "420px" : "520px";
    await expect(editor).toHaveCSS("min-height", minimum);
    await expect(editor).toHaveCSS("max-height", maximum);
    await expect(editor).toHaveCSS("padding", width <= 650 ? "16px" : "16px 24px");
    await expect(composer).toHaveCSS("position", compact ? "static" : "sticky");
    if (width <= 650) await expect(page.locator(".quick-notes-page")).toHaveCSS("padding", "16px");
    await expect(composer).not.toContainText("⌘ / Ctrl + Enter");
    await expect(page.locator(".quick-notes-heading>div>span").first()).toBeVisible({ visible: width > 650 });
    const columns = await page.locator(".quick-notes-layout").evaluate(element => getComputedStyle(element).gridTemplateColumns.split(" ").length);
    expect(columns).toBe(compact ? 1 : 2);
    await composer.getByRole("button", { name: "展开编辑区", exact: true }).click();
    await expect(records).toBeHidden();
    await expect(editor).toHaveCSS("min-height", "520px");
    await expect(editor).toHaveCSS("max-height", "none");
    await page.keyboard.press("Escape");
    await expect(records).toBeVisible();
    await expect(editor).toHaveCSS("min-height", minimum);
    await expect(editor).toHaveCSS("max-height", maximum);
    await expect(editor).toHaveText("调整宽度和展开时保留草稿");
  }
});

test("quick notes preserves a local draft and retries an uncertain keyboard save with the same operation", async ({ page }) => {
  const requests: Array<Record<string, unknown>> = [];
  await page.route("**/quick-notes", async route => {
    if (route.request().method() !== "POST") return route.fallback();
    const body = route.request().postDataJSON();
    requests.push(body);
    await route.fulfill(requests.length === 1 ? { status: 503, json: { code: "WRITE_RESULT_UNKNOWN", message: "结果未知，请重试", request_id: "quick-note-retry" } } : { json: { code: "OK", message: "", request_id: "quick-note-saved", data: { ...note, ...body, version: 1 } } });
  });
  await page.goto("/documents/quick-notes");
  const composer = page.getByRole("region", { name: "快速记录", exact: true });
  const editor = composer.getByRole("textbox", { name: "随手记正文" });
  await editor.fill("跨刷新保留的灵感");
  await composer.getByRole("button", { name: "添加标签", exact: true }).click();
  await page.locator(".quick-note-tag-options").getByRole("button", { name: "设计", exact: true }).click();
  await composer.getByRole("button", { name: "添加标签", exact: true }).click();
  await page.reload();
  await expect(editor).toHaveText("跨刷新保留的灵感");
  await expect(composer.locator(".quick-note-selected-tag")).toContainText("设计");
  await editor.dispatchEvent("keydown", { key: "Enter", ctrlKey: true, isComposing: true });
  await expect.poll(() => requests.length).toBe(0);
  const chooser = page.waitForEvent("filechooser");
  await composer.getByRole("button", { name: "添加附件", exact: true }).click();
  await (await chooser).setFiles([]);
  await editor.focus();
  await page.keyboard.press("Control+Enter");
  await expect(composer.getByRole("button", { name: "重试保存", exact: true })).toBeVisible();
  await composer.getByRole("button", { name: "重试保存", exact: true }).click();
  await expect.poll(() => requests.length).toBe(2);
  expect(requests[0]).toEqual(requests[1]);
  expect(requests[0]).toMatchObject({ expected_version: 0, operation_id: expect.any(String), tag_ids: [tag.id] });
  expect(JSON.stringify(requests[0].blocks)).toContain("跨刷新保留的灵感");
  await expect(editor).toHaveText("");
  await expect(composer.getByText("已记下", { exact: true })).toBeVisible();
});

test("the edit dialog keeps its own viewport sizing outside the document column", async ({ page }) => {
  await page.goto("/documents/quick-notes");
  await page.getByRole("button", { name: "编辑记录", exact: true }).click();
  const editor = page.getByRole("dialog", { name: "编辑随手记" }).getByRole("textbox", { name: "随手记正文" });
  for (const width of [390, 1100, 1101]) {
    await page.setViewportSize({ width, height: 900 });
    await expect(editor).toHaveCSS("min-height", width <= 1100 ? "220px" : "320px");
    await expect(editor).toHaveCSS("max-height", width <= 1100 ? "420px" : "520px");
  }
});

test("quick note editing retains version and restores the record action focus after Escape", async ({ page }) => {
  await page.goto("/documents/quick-notes");
  const trigger = page.getByRole("button", { name: "编辑记录", exact: true });
  await trigger.click();
  const dialog = page.getByRole("dialog", { name: "编辑随手记", exact: true });
  await dialog.getByRole("textbox", { name: "随手记正文" }).fill("继续编辑的草稿");
  await page.keyboard.press("Escape");
  await expect(trigger).toBeFocused();
  await trigger.click();
  await expect(dialog.getByRole("textbox", { name: "随手记正文" })).toHaveText("继续编辑的草稿");
  let saved: Record<string, unknown> | undefined;
  await page.route(`**/quick-notes/${note.id}`, async route => {
    saved = route.request().postDataJSON();
    await route.fulfill({ json: { code: "OK", message: "", request_id: "edit-note", data: { ...note, ...saved, version: 5 } } });
  });
  await dialog.getByRole("button", { name: "保存修改", exact: true }).click();
  await expect.poll(() => saved).toMatchObject({ expected_version: note.version, operation_id: expect.any(String) });
  await expect(dialog).toBeHidden();
});

test.describe("quick note touch controls", () => {
  test.use({ hasTouch: true, isMobile: true, viewport: { width: 390, height: 900 } });
  test("keeps native format tools and selected tag removal reachable", async ({ page }) => {
    await page.goto("/documents/quick-notes");
    const composer = page.getByRole("region", { name: "快速记录", exact: true });
    const tool = composer.getByRole("button", { name: "加粗", exact: true });
    expect((await tool.boundingBox())!.width).toBeGreaterThanOrEqual(24);
    expect((await tool.boundingBox())!.height).toBeGreaterThanOrEqual(24);
    await composer.getByRole("button", { name: "添加标签", exact: true }).click();
    await page.locator(".quick-note-tag-options").getByRole("button", { name: "设计", exact: true }).click();
    const remove = composer.getByRole("button", { name: "移除标签 设计", exact: true });
    expect((await remove.boundingBox())!.width).toBeGreaterThanOrEqual(24);
    expect((await remove.boundingBox())!.height).toBeGreaterThanOrEqual(24);
    expect(await page.locator(".quick-notes-page").evaluate(element => element.scrollWidth <= element.clientWidth)).toBe(true);
  });
});


test("quick notes remains keyboard reachable with forced colors and reduced motion", async ({ page }) => {
  await page.emulateMedia({ forcedColors: "active", reducedMotion: "reduce" });
  await page.goto("/documents/quick-notes");
  const composer = page.getByRole("region", { name: "快速记录", exact: true });
  await expect(composer).toHaveCSS("box-shadow", "none");
  await composer.getByRole("button", { name: "添加标签", exact: true }).focus();
  await expectVisibleKeyboardFocus(composer.getByRole("button", { name: "添加标签", exact: true }));
  await page.keyboard.press("Enter");
  await expect(page.locator(".quick-note-tag-options")).toBeVisible();
  await expect(page.locator(".quick-note-tag-options").getByRole("button").first()).toBeFocused();
  await page.locator(".quick-note-tag-options").getByRole("button", { name: "设计", exact: true }).click();
  await expect(composer.locator(".quick-note-selected-tag")).toContainText("设计");
});


test("quick note tag management keeps the narrow form, rename version and delete confirmation", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 900 });
  const writes: Array<{ method: string; body: Record<string, unknown> }> = [];
  await page.route(`**/quick-note-tags/${tag.id}`, async route => {
    writes.push({ method: route.request().method(), body: route.request().postDataJSON() });
    await route.fulfill({ json: { code: "OK", message: "", request_id: "tag-write", data: { ...tag, name: "调整后的标签", version: 4 } } });
  });
  await page.goto("/documents/quick-notes");
  await page.getByRole("button", { name: "管理标签", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "管理标签", exact: true });
  await dialog.getByRole("button", { name: "重命名标签 设计", exact: true }).click();
  await expect(dialog.getByRole("textbox", { name: "标签新名称", exact: true })).toHaveValue("设计");
  await dialog.getByRole("textbox", { name: "标签新名称", exact: true }).fill("调整后的标签");
  await dialog.getByRole("button", { name: "保存名称", exact: true }).click();
  await expect.poll(() => writes.length).toBe(1);
  expect(writes[0]).toMatchObject({ method: "PUT", body: { expected_version: tag.version, name: "调整后的标签", operation_id: expect.any(String) } });
  await dialog.getByRole("button", { name: "删除标签 设计", exact: true }).click();
  await expect(dialog.getByText("删除“设计”标签？已有记录会保留。", { exact: true })).toBeVisible();
  await dialog.getByRole("button", { name: "取消", exact: true }).click();
  expect(await dialog.evaluate(element => element.scrollWidth <= element.clientWidth)).toBe(true);
  await dialog.evaluate(element => Promise.all(element.getAnimations({ subtree: true }).map(animation => animation.finished)));
  expect((await new AxeBuilder({ page }).include('[role="dialog"]').analyze()).violations).toEqual([]);
});


for (const theme of ["light", "dark"]) for (const width of [1280, 390]) {
  test(`quick notes ${theme} empty state at ${width}px uses the shared plain presentation`, async ({ page }) => {
    await page.addInitScript(theme => localStorage.setItem("orbis.appearance", theme), theme);
    await page.setViewportSize({ width, height: 900 });
    await page.route(url => url.pathname.includes("/api/v1/") && url.pathname.endsWith("/quick-notes"), route => route.fulfill({ json: { code: "OK", message: "", request_id: "empty-notes", data: pageData([]) } }));
    await page.goto("/documents/quick-notes");
    const empty = page.locator(".quick-notes-empty");
    await expect(empty.getByRole("heading", { name: "记下第一个想法", exact: true })).toBeVisible();
    await expect(empty).toHaveAttribute("data-slot", "ob-empty-state");
    await expect(empty).toHaveCSS("min-height", "340px");
    await expect(empty).toHaveCSS("padding", "24px");
    await expect(empty).toHaveCSS("gap", "12px");
    expect(await empty.evaluate(element => [...element.children].map(child => child.tagName.toLowerCase()))).toEqual(["svg", "h2", "p"]);
    expect((await new AxeBuilder({ page }).include(".quick-notes-page").analyze()).violations).toEqual([]);
  });
}

test("quick note view options and record actions keep stable elements and the original patch intent", async ({ page }) => {
  let current = { ...note, deleted_at_ms: null as number | null };
  const writes: Array<Record<string, unknown>> = [];
  await page.route(url => url.pathname.includes("/api/v1/") && url.pathname.endsWith("/quick-notes"), async route => {
    const deleted = new URL(route.request().url()).searchParams.get("deleted") === "true";
    await route.fulfill({ json: { code: "OK", message: "", request_id: "action-notes", data: pageData((current.deleted_at_ms !== null) === deleted ? [current] : []) } });
  });
  await page.route(`**/quick-notes/${note.id}`, async route => {
    const body = route.request().postDataJSON();
    writes.push(body);
    current = { ...current, is_pinned: body.is_pinned ?? current.is_pinned, deleted_at_ms: body.is_deleted === undefined ? current.deleted_at_ms : body.is_deleted ? now : null, version: current.version + 1 };
    await route.fulfill({ json: { code: "OK", message: "", request_id: "action-patch", data: current } });
  });
  await page.goto("/documents/quick-notes");
  const view = page.getByRole("group", { name: "记录展示方式", exact: true });
  await expect(view.getByRole("button")).toHaveCount(2);
  expect(await view.getByRole("button").evaluateAll(elements => elements.map(element => ({ label: element.getAttribute("aria-label"), title: element.getAttribute("title"), icon: element.querySelector("svg")?.getAttribute("width") })))).toEqual([
    { label: "列表视图", title: "列表视图", icon: "17" },
    { label: "卡片视图", title: "卡片视图", icon: "17" },
  ]);
  const cards = view.getByRole("button", { name: "卡片视图", exact: true });
  await cards.focus();
  await cards.press("Space");
  await expect(cards).toBeFocused();
  await expect(cards).toHaveAttribute("aria-pressed", "true");
  const card = page.getByRole("article", { name: "随手记记录", exact: true });
  await expect(card.getByRole("button")).toHaveCount(3);
  expect(await card.getByRole("button").evaluateAll(elements => elements.map(element => ({ label: element.getAttribute("aria-label"), title: element.getAttribute("title"), icon: element.querySelector("svg")?.getAttribute("width") })))).toEqual([
    { label: "编辑记录", title: "编辑记录", icon: "15" },
    { label: "取消置顶", title: "取消置顶", icon: "15" },
    { label: "移入回收站", title: "移入回收站", icon: "15" },
  ]);
  const pin = card.getByRole("button", { name: "取消置顶", exact: true });
  await pin.evaluate(element => element.setAttribute("data-action-identity", "original-pin"));
  await pin.click();
  const unpinned = card.getByRole("button", { name: "置顶记录", exact: true });
  await expect(unpinned).toHaveAttribute("data-action-identity", "original-pin");
  await card.getByRole("button", { name: "移入回收站", exact: true }).click();
  await expect(card).toHaveCount(0);
  await page.getByRole("button", { name: "查看回收站", exact: true }).click();
  await expect(card.getByRole("button", { name: "恢复记录", exact: true })).toHaveAttribute("title", "恢复记录");
  await expect(card.getByRole("button")).toHaveCount(1);
  await expect(card.getByRole("button", { name: "恢复记录", exact: true }).locator("svg")).toHaveAttribute("width", "15");
  await card.getByRole("button", { name: "恢复记录", exact: true }).click();
  await expect(card).toHaveCount(0);
  expect(writes).toEqual([
    { is_pinned: false, expected_version: 4, operation_id: expect.any(String) },
    { is_deleted: true, expected_version: 5, operation_id: expect.any(String) },
    { is_deleted: false, expected_version: 6, operation_id: expect.any(String) },
  ]);
  expect(new Set(writes.map(write => write.operation_id)).size).toBe(3);
});

for (const { theme, width } of [{ theme: "light", width: 1280 }, { theme: "dark", width: 390 }] as const) test(`media acceptance: quick notes ${theme} ${width} retains keyboard selection and the cancelled edit draft`, async ({ page }, info) => {
  const writes: string[] = [];
  const draft = "媒体模式保留的草稿";
  const evidence: Record<string, unknown> = { theme, width, forcedColors: "active", reducedMotion: "reduce", writes };
  page.on("request", request => { if (request.url().includes("/api/v1/") && request.method() !== "GET") writes.push(`${request.method()} ${new URL(request.url()).pathname}`); });
  await page.setViewportSize({ width, height: 900 });
  await page.addInitScript(theme => localStorage.setItem("orbis.appearance", theme), theme);
  await page.emulateMedia({ forcedColors: "active", reducedMotion: "reduce" });
  try {
    await page.goto("/documents/quick-notes");
    // 原生选区与焦点处理需要推进的当前页时钟，不改变共享 fixture。
    await page.evaluate(() => { Date.now = () => new Date().getTime(); });
    const trigger = page.getByRole("button", { name: "编辑记录", exact: true });
    await trigger.focus();
    evidence.triggerFocus = await expectVisibleKeyboardFocus(trigger);
    await page.keyboard.press("Enter");
    const dialog = page.getByRole("dialog", { name: "编辑随手记", exact: true });
    await expect(dialog).toBeVisible();
    const close = dialog.getByRole("button", { name: "关闭", exact: true });
    await close.focus();
    evidence.dialogFocus = await expectVisibleKeyboardFocus(close);
    const editor = dialog.getByRole("textbox", { name: "随手记正文", exact: true });
    await editor.focus();
    await page.keyboard.press("ControlOrMeta+A");
    await settleNativeEditorSelection(page, editor);
    expect(await page.evaluate(() => window.getSelection()?.toString())).toBe("保留原记录");
    await page.keyboard.insertText(draft);
    await expect(editor).toHaveText(draft);
    // PM 会补偿刚聚焦后的折叠文首；从已证实的输入末尾反向选择相同全文。
    await settleNativeEditorSelection(page, editor);
    await expect.poll(() => editor.evaluate(element => {
      const selection = window.getSelection();
      if (!selection?.rangeCount || !selection.isCollapsed || !selection.focusNode || !element.contains(selection.focusNode)) return null;
      const beforeCaret = selection.getRangeAt(0).cloneRange();
      beforeCaret.selectNodeContents(element);
      beforeCaret.setEnd(selection.focusNode, selection.focusOffset);
      return beforeCaret.toString();
    })).toBe(draft);
    const apple = await page.evaluate(() => /Mac|iPhone|iPad/.test(navigator.platform));
    await page.keyboard.press(apple ? "Meta+Shift+ArrowLeft" : "Shift+Home");
    await settleNativeEditorSelection(page, editor);
    evidence.selection = await page.evaluate(() => window.getSelection()?.toString());
    expect(evidence.selection).toBe(draft);
    await expect(editor).toBeFocused();
    await expect(dialog.getByText("未保存", { exact: true })).toBeVisible();
    evidence.editMotion = await expectNoContinuingMotion(dialog);
    const editAxe = await new AxeBuilder({ page }).include('[role="dialog"]').analyze();
    expect(editAxe.violations).toEqual([]);
    await page.keyboard.press("Escape");
    await expect(dialog).toBeHidden();
    evidence.restoredFocus = await expectVisibleKeyboardFocus(trigger);
    await expect(page.getByRole("article", { name: "随手记记录", exact: true }).getByText("保留原记录", { exact: true })).toBeVisible();
    await page.keyboard.press("Enter");
    await expect(editor).toHaveText(draft);
    await expect(dialog.getByRole("button", { name: "移除标签 设计", exact: true })).toBeVisible();
    evidence.reopenedDraft = await editor.innerText();
    evidence.reopenedMotion = await expectNoContinuingMotion(dialog);
    const reopenedAxe = await new AxeBuilder({ page }).include('[role="dialog"]').analyze();
    evidence.axe = { edit: editAxe.violations, reopened: reopenedAxe.violations };
    expect(reopenedAxe.violations).toEqual([]);
    await page.keyboard.press("Escape");
    await expect(dialog).toBeHidden();
    evidence.finalFocus = await expectVisibleKeyboardFocus(trigger);
    expect(writes).toEqual([]);
  } finally {
    await info.attach("quick-notes-media-acceptance", { body: JSON.stringify(evidence, null, 2), contentType: "application/json" });
  }
});
