import { Buffer } from "node:buffer";
import { desktopRailWidth, documentNavWidth } from "../../e2e/helpers/workspace-rendering";
import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Locator } from "@playwright/test";
import { expectNoContinuingMotion, expectVisibleKeyboardFocus } from "../fixtures/media";
import { documentEditorHTTP, documentId } from "../fixtures/document-editor";

const now = Date.parse("2026-11-01T00:00:00Z");
const workspace = { id: "00000000-0000-4000-8000-000000000002", name: "文档布局空间", role: "owner", created_at_ms: 1, updated_at_ms: 1 };
const user = { id: "00000000-0000-4000-8000-000000000001", email: "owner@example.com", display_name: "布局成员", bio: "测试资料", avatar_asset_id: null, preferred_workspace_id: workspace.id, profile_version: 1, created_at_ms: 1, updated_at_ms: 1 };
const resource = { workspace_id: workspace.id, is_archived: false, archived_at_ms: null, created_at_ms: now, updated_at_ms: now };
const group = { ...resource, id: "00000000-0000-4000-8000-000000000009", name: "项目文档", is_default: true, sort_order: 0, version: 1 };
const notebooks = [3, 4, 5].map((id, index) => ({ ...resource, id: `00000000-0000-4000-8000-00000000000${id}`, group_id: group.id, title: ["产品研发笔记本", "阅读资料", "工作手记"][index], sort_order: index, icon: null, metadata_version: 1, directory_version: 1 }));
const notes = [6, 7, 8].map((id, index) => ({ ...resource, id: `00000000-0000-4000-8000-00000000000${id}`, collection_id: notebooks[0].id, parent_id: index === 1 ? "00000000-0000-4000-8000-000000000006" : null, position: index, title: ["开始使用", "安装与配置", "功能说明"][index], content_version: 1, summary: "布局验证文档" }));
const pageData = (items: unknown[]) => ({ items, pagination: { page: 1, page_size: 100, total: items.length } });

test.beforeEach(async ({ page }) => {
  await page.addInitScript(({ user, workspace, now, pinned }) => {
    Date.now = () => now;
    localStorage.setItem("orbis.auth.v2", JSON.stringify({ user, workspace, accessToken: "layout", refreshToken: "layout-refresh", credentialID: "layout-session" }));
    localStorage.setItem(`orbis.pinnedNotebooks.${workspace.id}`, JSON.stringify([pinned]));
  }, { user, workspace, now, pinned: notebooks[0].id });
  await page.route("**/api/v1/**", async route => {
    const path = new URL(route.request().url()).pathname;
    let data: unknown = pageData([]);
    if (path.endsWith("/collection-groups")) data = pageData([group]);
    else if (path.endsWith(`/collections/${notebooks[0].id}/documents`)) data = pageData(notes);
    else if (path.endsWith("/collections")) data = pageData(notebooks);
    else if (path.endsWith("/documents")) data = pageData(notes);
    else if (path.includes("/collections/")) data = notebooks.find(item => path.endsWith(`/${item.id}`));
    else if (path === "/api/v1/me") data = user;
    else if (path === "/api/v1/workspaces") data = pageData([workspace]);
    await route.fulfill({ json: { code: "OK", message: "", request_id: "document-layout", data } });
  });
});

const refreshRoutes = [
  { path: "/documents", module: "features/documents/DocumentOverviewPage.tsx", heading: "我的文档", pending: ".notebook-overview" },
  { path: `/collections/${notebooks[0].id}`, module: "features/documents/NotebookPage.tsx", heading: notebooks[0].title, pending: ".notebook-home" },
  { path: `/documents/${documentId}`, module: "app/DocumentRoute.tsx", heading: "界面平台化设计", pending: "article[aria-label='文档正文']" },
] as const;

for (const target of refreshRoutes) test(`hard refresh keeps the destination layout for ${target.module}`, async ({ page }) => {
  const isDocument = target.module === "app/DocumentRoute.tsx";
  if (isDocument) await documentEditorHTTP(page);
  await page.goto(target.path);
  if (isDocument) await expect(page.getByRole("textbox", { name: "文档标题" })).toHaveValue(target.heading);
  else await expect(page.getByRole("heading", { name: target.heading, exact: true }).first()).toBeVisible();

  let releaseWorkspace!: () => void;
  let releaseDestination!: () => void;
  const workspaceDelay = new Promise<void>(resolve => { releaseWorkspace = resolve; });
  const destinationDelay = new Promise<void>(resolve => { releaseDestination = resolve; });
  await page.route("**/src/app/WorkspaceRoute.tsx*", async route => { await workspaceDelay; await route.continue(); });
  await page.route(`**/src/${target.module}*`, async route => { await destinationDelay; await route.continue(); });
  const refreshing = page.reload({ waitUntil: "domcontentloaded" });
  try {
    const startup = page.locator(".workspace-startup");
    await expect(startup.locator(target.pending)).toBeVisible();
    await expect(page.getByRole("heading", { name: "在线文档", exact: true })).toHaveCount(0);
    releaseWorkspace();
    const content = page.locator("#workspace-main-content");
    await expect(content.locator(target.pending)).toBeVisible();
    await expect(page.getByRole("heading", { name: "在线文档", exact: true })).toHaveCount(0);
    if (isDocument) {
      await expect(page.locator(".workspace-toolbar .document-save-state")).toHaveText("加载中…");
      await expect(page.getByRole("status", { name: "正在打开文档…" })).toBeVisible();
    }
    if (target.path === "/documents") {
      await expect(content.getByRole("heading", { name: "我的文档", exact: true })).toBeVisible();
      await expect(content.getByRole("button", { name: "新建笔记本", exact: true })).toBeDisabled();
    }
  } finally {
    releaseWorkspace();
    releaseDestination();
    await refreshing;
  }
  await expect(page).toHaveURL(target.path);
  if (isDocument) await expect(page.getByRole("textbox", { name: "文档标题" })).toHaveValue(target.heading);
  else await expect(page.getByRole("heading", { name: target.heading, exact: true }).first()).toBeVisible();
});

test("recent edits filter by title and notebook without losing content types", async ({ page }) => {
  const sheet = { ...notes[1], collection_id: notebooks[1].id, title: "安装计划表", sheet_id: "00000000-0000-4000-8000-000000000010", updated_at_ms: now - 86_400_000 };
  await page.route(url => url.pathname.endsWith("/documents") && !url.pathname.includes("/collections/"), route =>
    route.fulfill({ json: { code: "OK", message: "", request_id: "recent-layout", data: pageData([notes[0], sheet]) } }),
  );
  await page.goto("/documents/recent");
  await expect(page.getByRole("region", { name: "今天", exact: true }).getByRole("link", { name: notes[0].title, exact: true })).toBeVisible();
  const yesterday = page.getByRole("region", { name: "昨天", exact: true });
  await expect(yesterday.getByRole("link", { name: sheet.title, exact: true })).toHaveAttribute("href", `/documents/${sheet.id}`);
  await expect(yesterday.getByTitle("数据表", { exact: true })).toBeVisible();

  await page.getByRole("searchbox", { name: "搜索文档标题" }).fill("安装");
  await expect(page.getByRole("link", { name: notes[0].title, exact: true })).toHaveCount(0);
  const selector = page.getByRole("combobox", { name: "按笔记本筛选" });
  await selector.click();
  const notebookSearch = page.getByRole("combobox", { name: "搜索笔记本…", exact: true });
  await expect(notebookSearch).toBeVisible();
  await expect(selector).toBeFocused();
  await page.keyboard.press("a");
  await expect(notebookSearch).toHaveValue("");
  const notebookPopup = page.getByRole("dialog", { name: "按笔记本筛选" });
  await expect(notebookPopup).toHaveAttribute("data-size", "sm");
  await expect(notebookSearch).toHaveCSS("font-size", "13px");
  await expect(notebookPopup.getByRole("option", { name: "全部笔记本", exact: true })).toHaveCSS("min-height", "30px");
  const triggerBounds = (await selector.boundingBox())!;
  const popupBounds = (await notebookPopup.boundingBox())!;
  expect(popupBounds.width).toBeGreaterThan(triggerBounds.width);
  expect(popupBounds.x + popupBounds.width).toBeLessThanOrEqual(page.viewportSize()!.width);
  await notebookSearch.click();
  await expect(notebookSearch).toBeFocused();
  await notebookSearch.fill("研发");
  await expect(page.getByRole("option", { name: notebooks[1].title, exact: true })).toHaveCount(0);
  await page.getByRole("option", { name: notebooks[0].title, exact: true }).click();
  await expect(page.getByText("没有符合条件的文档。")).toBeVisible();
  await selector.click();
  await page.getByRole("option", { name: notebooks[1].title, exact: true }).click();
  await expect(yesterday.getByRole("link", { name: sheet.title, exact: true })).toBeVisible();
  await page.reload();
  await expect(page.getByRole("searchbox", { name: "搜索文档标题" })).toHaveValue("安装");
  await expect(selector).toContainText(notebooks[1].title);
  await expect(yesterday.getByRole("link", { name: sheet.title, exact: true })).toBeVisible();
});

test("the shelf can create, rename and archive a group without leaving the shelf", async ({ page }) => {
  const createdGroup = { ...group, id: "00000000-0000-4000-8000-000000000042", name: "新项目", is_default: false, sort_order: 1 };
  let current: typeof createdGroup | undefined;
  await page.route(url => url.pathname.endsWith("/collection-groups"), async route => {
    if (route.request().method() === "POST") {
      expect(route.request().postDataJSON()).toEqual({ name: createdGroup.name, sort_order: 1 });
      current = createdGroup;
      await route.fulfill({ status: 201, json: { code: "OK", message: "", request_id: "new-group", data: createdGroup } });
    } else {
      await route.fulfill({ json: { code: "OK", message: "", request_id: "list-groups", data: pageData(current ? [group, current] : [group]) } });
    }
  });
  await page.route(`**/collection-groups/${createdGroup.id}`, async route => {
    if (route.request().method() === "PATCH") {
      expect(route.request().postDataJSON()).toEqual({ name: "团队项目", expected_version: 1 });
      current = { ...createdGroup, name: "团队项目", version: 2 };
    }
    await route.fulfill({ json: { code: "OK", message: "", request_id: "group-detail", data: current ?? { ...createdGroup, is_archived: true } } });
  });
  await page.route(`**/collection-groups/${createdGroup.id}/archive`, async route => {
    expect(route.request().postDataJSON()).toEqual({ archived: true, expected_version: 2 });
    current = undefined;
    await route.fulfill({ json: { code: "OK", message: "", request_id: "archive-group", data: { ...createdGroup, is_archived: true, version: 3 } } });
  });
  await page.goto("/documents");
  await page.getByRole("button", { name: "新建分组", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "新建分组", exact: true });
  await dialog.getByRole("textbox", { name: "分组名称" }).fill(createdGroup.name);
  await dialog.getByRole("button", { name: "创建分组", exact: true }).click();
  await expect(page).toHaveURL(`/documents?group=${createdGroup.id}`);
  const target = page.locator(`#group-${createdGroup.id}`);
  await expect(target.getByRole("button", { name: /^新项目/ })).toBeVisible();
  await expect(target).toBeFocused();
  await target.getByRole("button", { name: "分组操作：新项目" }).click();
  await page.getByRole("menuitem", { name: "重命名分组" }).click();
  const rename = page.getByRole("dialog", { name: "重命名分组", exact: true });
  await rename.getByRole("textbox", { name: "分组名称" }).fill("团队项目");
  await rename.getByRole("button", { name: "保存", exact: true }).click();
  await target.getByRole("button", { name: "分组操作：团队项目" }).click();
  await page.getByRole("menuitem", { name: "归档分组" }).click();
  await expect(target).toHaveCount(0);
  await expect(page).toHaveURL("/documents");
});

test("the old address opens an exact group on the same shelf with the new notebook cards", async ({ page }) => {
  const outside = { ...group, id: "00000000-0000-4000-8000-000000000043", name: "定位的分组", is_default: false };
  const book = { ...notebooks[1], id: "00000000-0000-4000-8000-000000000044", title: "定位的笔记本", group_id: outside.id };
  await page.route(`**/collection-groups/${outside.id}`, route => route.fulfill({ json: { code: "OK", message: "", request_id: "exact-group", data: outside } }));
  await page.route(url => url.pathname.endsWith("/collections") && url.searchParams.get("group_id") === outside.id, route =>
    route.fulfill({ json: { code: "OK", message: "", request_id: "group-books", data: pageData([book]) } }),
  );
  await page.goto(`/documents/collections?group=${outside.id}`);
  await expect(page).toHaveURL(`/documents?group=${outside.id}`);
  const target = page.getByRole("region", { name: outside.name, exact: true });
  await expect(target.locator(".notebook-overview-card").getByRole("link", { name: book.title, exact: true })).toHaveAttribute("href", `/collections/${book.id}`);
  await expect(target).toBeFocused();
  await expect(page.getByRole("heading", { name: "我的笔记本", exact: true })).toHaveCount(0);
});

test("notebook sidebar registers sortable rows and saves the sibling order after a drag", async ({ page }) => {
  const [first, , last] = notes;
  const notebook = notebooks[0];
  const path = `/collections/${notebook.id}`;
  const writes: unknown[] = [];
  let items = [first, last];

  await page.route(url => url.pathname.endsWith(path + "/documents") || url.pathname.endsWith(path + "/order"), async route => {
    const request = route.request();
    if (request.method() === "PUT") {
      writes.push(request.postDataJSON());
      items = [last, first].map((note, position) => ({ ...note, position }));
    }
    await route.fulfill({ json: { code: "OK", message: "", request_id: "directory-drag", data: request.method() === "PUT" ? {} : pageData(items) } });
  });

  await page.goto(path);
  const sidebar = page.getByRole("navigation", { name: "笔记本文档" });
  const links = sidebar.getByRole("link");
  await expect(links).toHaveText([first.title, last.title]);
  const from = await links.first().boundingBox();
  const to = await links.last().boundingBox();
  if (!from || !to) throw new Error("Expected both notebook rows to be visible");
  const x = from.x + from.width / 2;
  await page.mouse.move(x, from.y + from.height / 2);
  await page.mouse.down();
  await page.mouse.move(x, to.y + to.height * 0.8, { steps: 12 });
  await page.mouse.up();

  await expect.poll(() => writes).toEqual([{
    expected_directory_version: notebook.directory_version, parent_id: null, document_ids: [last.id, first.id],
  }]);
  await expect(links).toHaveText([last.title, first.title]);
  await page.reload();
  await expect(links).toHaveText([last.title, first.title]);
});

test("notebook map and sidebar search follow the real directory hierarchy", async ({ page }) => {
  await page.goto(`/collections/${notebooks[0].id}`);
  const shortcuts = page.getByRole("button", { name: "常用笔记本", exact: true });
  await expect(shortcuts).toHaveText("");
  await shortcuts.hover();
  await expect(page.getByRole("tooltip")).toHaveText("常用笔记本");
  const popup = page.getByRole("dialog", { name: "常用笔记本", exact: true });
  await expect(popup.getByRole("link", { name: notebooks[0].title, exact: true })).toHaveAttribute("aria-current", "page");
  await expect(page.getByRole("tooltip")).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(popup).toBeHidden();

  await page.getByRole("tab", { name: "脑图", exact: true }).click();
  const map = page.getByRole("region", { name: "笔记本目录脑图", exact: true });
  const child = map.getByRole("link", { name: notes[1].title, exact: true });
  await expect(child).toHaveCount(0);
  await map.getByRole("button", { name: `展开脑图分支：${notes[0].title}` }).click();
  await expect(child).toHaveAttribute("href", `/documents/${notes[1].id}`);
  await map.getByRole("button", { name: `收起脑图分支：${notes[0].title}` }).click();
  await expect(child).toHaveCount(0);
  await map.getByRole("button", { name: `展开脑图分支：${notes[0].title}` }).click();
  await expect(child).toBeVisible();
  await page.getByRole("button", { name: "放大脑图" }).click();
  await expect(page.getByRole("status", { name: "脑图缩放比例" })).toHaveText("125%");
  await page.getByRole("button", { name: "重置脑图视图" }).click();
  await expect(page.getByRole("status", { name: "脑图缩放比例" })).toHaveText("100%");

  const sidebar = page.getByRole("navigation", { name: "笔记本目录", exact: true });
  await sidebar.getByRole("searchbox", { name: "搜索笔记本" }).fill(notes[1].title);
  await expect(sidebar.getByRole("link", { name: notes[1].title, exact: true })).toBeVisible();
  await expect(sidebar.getByRole("link", { name: notes[0].title, exact: true })).toBeVisible();
  await expect(sidebar.getByRole("link", { name: notes[2].title, exact: true })).toHaveCount(0);
  await sidebar.getByRole("searchbox", { name: "搜索笔记本" }).clear();
  await expect(sidebar.getByRole("link", { name: notes[2].title, exact: true })).toBeVisible();
});

test("current document keeps its navigation colors through hover, the menu and focus return", async ({ page }) => {
  await documentEditorHTTP(page);
  await page.addInitScript(() => localStorage.setItem("orbis.appearance", "light"));
  await page.goto(`/documents/${documentId}`);
  const row = page.locator(".document-context-row.is-active");
  const link = row.locator('[aria-current="page"]');
  const more = row.getByRole("button", { name: /^文档操作/ });
  const expectCurrent = async () => {
    await expect(row).toHaveCSS("background-color", "rgb(232, 238, 251)");
    await expect(link).toHaveCSS("color", "rgb(27, 93, 220)");
  };
  await expectCurrent();
  await link.hover();
  await expect(more).toBeVisible();
  await expectCurrent();
  await more.click();
  await page.mouse.move(0, 0);
  await expect(page.getByRole("menu", { name: /^文档操作/ })).toBeVisible();
  await expectCurrent();
  await page.keyboard.press("Escape");
  await expect(more).toBeFocused();
  await expectCurrent();
});

test("document sections share a desktop heading position", async ({ page }) => {
  await page.route("**/quick-notes/summary", route => route.fulfill({
    json: { code: "OK", message: "", request_id: "summary", data: { total: 0, untagged: 0, deleted: 0 } },
  }));
  // 最近编辑有纵向滚动条，其他三页可完整放下。
  const many = Array.from({ length: 20 }, (_, index) => ({
    ...notes[0], id: `00000000-0000-4000-8000-${String(400 + index).padStart(12, "0")}`, title: `文档 ${index}`,
  }));
  await page.route(url => url.pathname.endsWith("/documents") && !url.pathname.includes("/collections/") && url.pathname.includes("/api/"),
    route => route.fulfill({ json: { code: "OK", message: "", request_id: "long-list", data: pageData(many) } }));
  await page.goto("/documents");
  // 加载占位也显示「我的文档」，等真实书架挂载后再记录标题位置。
  await expect(page.locator(".notebook-overview-card-link").first()).toBeVisible();
  const navigation = page.getByRole("navigation", { name: "文档导航" });
  const origins = new Map<number, { x: number; y: number }>();
  for (const title of ["我的文档", "最近编辑", "随手记", "回收站"]) {
    if (title !== "我的文档") await navigation.getByRole("link", { name: title, exact: true }).click();
    const heading = page.getByRole("heading", { name: title, level: 1, exact: true });
    await expect(heading).toBeVisible();
    await page.evaluate(() => document.fonts.ready);
    for (const width of [1410, 1200, 1920]) {
      await page.setViewportSize({ width, height: 978 });
      if (title === "最近编辑") {
        await expect.poll(() => page.locator(".workspace-content").evaluate(el => el.scrollHeight > el.clientHeight)).toBe(true);
      }
      const position = await heading.evaluate(element => {
        const { x, y } = element.getBoundingClientRect();
        return { x, y };
      });
      if (title === "我的文档") origins.set(width, position);
      else expect(position, `${title} at ${width}px`).toEqual(origins.get(width));
    }
  }
});

test("the notebook header aligns navigation and keeps the bright create button keyboard accessible", async ({ page }) => {
  await page.setViewportSize({ width: 1410, height: 978 });
  await page.addInitScript(() => localStorage.setItem("orbis.appearance", "light"));
  await page.goto(`/collections/${notebooks[0].id}`);
  const location = page.getByRole("navigation", { name: "笔记本位置" });
  const back = location.getByRole("link", { name: "我的文档" });
  await expect(back).toHaveAttribute("href", "/documents");
  await expect(back.locator("svg")).toHaveCount(0);
  await expect(location.getByText(group.name)).toBeVisible();
  const sidebar = page.locator("#notebook-directory");
  const create = sidebar.getByRole("button", { name: "创建内容", exact: true });
  await expect(sidebar.getByRole("link", { name: "返回我的文档" })).toHaveCount(0);
  await expect(create).toBeEnabled();
  await expect(create).toHaveCSS("background-color", "rgb(255, 255, 255)");
  await expect(create).not.toHaveCSS("box-shadow", "none");
  await expect(create.locator("svg")).toHaveCount(1);
  await expect(create).toHaveText("");
  const primary = page.getByRole("button", { name: "新建内容", exact: true });
  await expect(primary).toHaveCSS("background-color", "rgb(0, 0, 0)");
  await expect(primary.locator("[data-icon]")).toHaveCount(2);
  await expect(primary).toHaveCSS("height", "34px");
  const more = page.getByRole("article", { name: "笔记本首页" }).getByRole("button", { name: "笔记本操作", exact: true });
  expect(await more.boundingBox()).toMatchObject({ width: 34, height: 34 });
  const center = async (item: Locator) => {
    const rect = (await item.boundingBox())!;
    return rect.y + rect.height / 2;
  };
  const toggle = page.locator(".workspace-menu-toggle");
  const y = await center(toggle);
  expect(await center(create)).toBe(y);
  expect(await center(back)).toBe(y);
  await create.focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("menu", { name: "创建内容" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(create).toBeFocused();
  await toggle.click();
  await expect(sidebar).toHaveCSS("width", "0px");
  expect(await center(back)).toBe(y);
  await back.click();
  await expect(page).toHaveURL(/\/documents$/);
});

test("the notebook uses segmented tabs and keeps controls fixed while panning a small map", async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem("orbis.appearance", "light"));
  await page.setViewportSize({ width: 1410, height: 978 });
  await page.goto(`/collections/${notebooks[0].id}`);
  const panel = page.getByRole("article", { name: "笔记本首页" });
  await expect(panel.getByRole("link", { name: notes[0].title, exact: true })).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
  const bounds = (await panel.boundingBox())!;
  const tabs = panel.getByRole("tablist", { name: "笔记本视图" });
  await expect(tabs).toHaveAttribute("data-variant", "default");
  await expect(tabs.locator("..")).toHaveCSS("border-bottom-width", "0px");
  await panel.getByRole("tab", { name: "脑图" }).click();
  const map = panel.getByRole("region", { name: "笔记本目录脑图" });
  await expect(map).toBeVisible();
  const hint = panel.getByText(/^拖动画布平移/);
  const controls = panel.getByRole("group", { name: "脑图视图控制" });
  const positions = () => Promise.all([panel.boundingBox(), map.boundingBox(), hint.boundingBox(), controls.boundingBox()]);
  const initial = await positions();
  const [surface, , caption, toolbar] = initial;
  expect(surface).toEqual(bounds);
  expect(caption!.x).toBe(bounds.x);
  expect(toolbar!.x + toolbar!.width).toBe(bounds.x + bounds.width);
  expect(toolbar!.y + toolbar!.height).toBe(bounds.y + bounds.height);
  expect(caption!.y + caption!.height / 2).toBe(toolbar!.y + toolbar!.height / 2);
  await expectMapCentered(map);
  const origin = await map.evaluate(el => [el.scrollLeft, el.scrollTop]);
  const frame = (await map.boundingBox())!;
  await page.mouse.move(frame.x + 50, frame.y + 50);
  await page.mouse.down();
  await page.mouse.move(frame.x + 110, frame.y + 90, { steps: 4 });
  await page.mouse.up();
  const moved = await map.evaluate(el => [el.scrollLeft, el.scrollTop]);
  expect(moved[0]).toBeCloseTo(origin[0] - 60, 0);
  expect(moved[1]).toBeCloseTo(origin[1] - 40, 0);
  expect(await positions()).toEqual(initial);
  await controls.getByRole("button", { name: "重置脑图视图" }).click();
  await expectMapCentered(map);
  await map.getByRole("button", { name: /展开脑图分支/ }).click();
  await expect(map.getByRole("link", { name: notes[1].title })).toBeVisible();
  expect(await positions()).toEqual(initial);
  for (const name of ["放大脑图", "放大脑图", "缩小脑图", "重置脑图视图"]) {
    await controls.getByRole("button", { name }).click();
    expect(await positions()).toEqual(initial);
  }
  await expectMapCentered(map);
});

async function expectMapCentered(map: Locator) {
  await expect.poll(() => map.evaluate(region => {
    const frame = region.getBoundingClientRect();
    const graph = region.firstElementChild!.getBoundingClientRect();
    const dx = graph.left + graph.width / 2 - frame.left - region.clientWidth / 2;
    const dy = graph.top + graph.height / 2 - frame.top - region.clientHeight / 2;
    return Math.max(Math.abs(dx), Math.abs(dy));
  })).toBeLessThanOrEqual(0.5);
}

test("overflowing maps pan inside the viewport and reset to the center", async ({ page }) => {
  const items = Array.from({ length: 12 }, (_, index) => ({
    ...notes[0], id: `00000000-0000-4000-8000-${String(index + 100).padStart(12, "0")}`, position: index, title: `文档 ${index + 1}`,
  }));
  await page.route(url => url.pathname.endsWith(`/collections/${notebooks[0].id}/documents`), route =>
    route.fulfill({ json: { code: "OK", message: "", request_id: "large-notebook-map", data: pageData(items) } }),
  );
  await page.setViewportSize({ width: 898, height: 888 });
  await page.goto(`/collections/${notebooks[0].id}`);
  await page.getByRole("tab", { name: "脑图" }).click();
  const map = page.getByRole("region", { name: "笔记本目录脑图" });
  const controls = page.getByRole("group", { name: "脑图视图控制" });
  await expectMapCentered(map);
  const initial = await controls.boundingBox();
  const scroll = () => map.evaluate(el => ({ x: el.scrollLeft, y: el.scrollTop }));
  const before = await scroll();
  expect(before.x).toBeGreaterThan(0);
  expect(before.y).toBeGreaterThan(0);
  const { x, y } = (await map.boundingBox())!;
  await page.mouse.move(x + 150, y + 120);
  await page.mouse.down();
  await page.mouse.move(x + 190, y + 160, { steps: 4 });
  await page.mouse.up();
  expect((await scroll()).y).toBeLessThan(before.y);
  expect(await controls.boundingBox()).toEqual(initial);
  await controls.getByRole("button", { name: "重置脑图视图" }).click();
  await expectMapCentered(map);
  await page.setViewportSize({ width: 1410, height: 978 });
  await expectMapCentered(map);
});

for (const viewport of [{ width: 898, height: 888 }, { width: 1410, height: 978 }]) {
  test(`sidebar toggle stays level with the logo and the shelf stays in place at ${viewport.width}px`, async ({ page }) => {
    await page.setViewportSize(viewport);
    await page.goto("/documents");
    const rail = page.getByRole("complementary", { name: "应用导航" });
    const firstCard = page.locator(".notebook-overview-card").first();
    await expect(firstCard).toBeVisible();
    await page.evaluate(() => document.fonts.ready);
    const brand = rail.getByRole("button", { name: "切换工作空间" });
    expect((await brand.boundingBox())!.y).toBeLessThanOrEqual(8);
    const logo = (await brand.locator("svg").boundingBox())!;
    const heading = page.getByRole("heading", { name: "我的文档", exact: true });
    const elements = [
      brand,
      rail.getByRole("link", { name: "在线文档" }),
      heading,
      page.getByRole("button", { name: "新建分组", exact: true }),
      firstCard,
    ];
    const tops = () => Promise.all(elements.map(async element => (await element.boundingBox())!.y));
    const initial = await tops();
    const navigation = page.locator(".workspace-main-navigation");
    const icon = page.locator(".workspace-menu-toggle svg");
    const position = (await icon.boundingBox())!;
    expect(position.y + position.height / 2).toBe(logo.y + logo.height / 2);

    for (const [name, width] of [["收起侧栏", `${desktopRailWidth}px`], ["展开侧栏", `${documentNavWidth}px`]] as const) {
      const toggle = page.getByRole("button", { name, exact: true });
      await toggle.hover();
      await page.mouse.down();
      expect(await icon.boundingBox()).toEqual(position);
      await page.mouse.up();
      await expect(navigation).toHaveCSS("width", width);
      expect(await icon.boundingBox()).toEqual(position);
      expect(await tops()).toEqual(initial);
      expect(position.x + position.width).toBeLessThan((await heading.boundingBox())!.x);
    }
  });
}

test("the shelf highlights the whole card without resizing it or changing the cover", async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem("orbis.appearance", "light"));
  await page.goto("/documents");
  const shelf = page.locator(".notebook-overview");
  const card = shelf.getByRole("region", { name: group.name, exact: true }).locator(".notebook-overview-card").first();
  const cover = card.getByRole("link", { name: notebooks[0].title, exact: true });
  const more = card.getByRole("button", { name: /^笔记本操作/ });
  await expect(cover).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
  await expect(shelf).toHaveCSS("background-color", "rgb(242, 244, 247)");
  await expect(shelf.locator('.page-actions [data-icon="inline-start"]')).toHaveCount(2);
  await expect(shelf.getByRole("button", { name: "新建分组", exact: true })).toHaveCSS("background-color", "rgb(231, 234, 239)");
  await expect(card).toHaveCSS("background-color", "rgb(252, 252, 253)");
  await expect(more).toHaveCSS("opacity", "0");
  const bounds = await card.boundingBox();
  const restingShadow = await card.evaluate(element => getComputedStyle(element).boxShadow);
  const coverColor = await cover.evaluate(element => getComputedStyle(element).backgroundColor);
  expect(restingShadow).not.toBe("none");

  await cover.hover();
  await expect(more).toHaveCSS("opacity", "1");
  await expect(card).toHaveCSS("background-color", "rgb(255, 255, 255)");
  await expect(card).not.toHaveCSS("box-shadow", restingShadow);
  await expect(cover).toHaveCSS("background-color", coverColor);
  expect(await card.boundingBox()).toEqual(bounds);

  await page.mouse.move(0, 0);
  await expect(card).toHaveCSS("box-shadow", restingShadow);
  await expect(more).toHaveCSS("opacity", "0");
  await more.focus();
  await expect(more).toHaveCSS("opacity", "1");
  await more.press("Enter");
  await expect(page.getByRole("menuitem", { name: "编辑笔记本" })).toBeVisible();
  await expect(more).toHaveCSS("opacity", "1");
  await page.keyboard.press("Escape");
  await expect(more).toBeFocused();
});

for (const theme of ["light", "dark"]) for (const width of [1280, 390]) {
  test(`document workbench ${theme} at ${width}px keeps layout and navigation`, async ({ page }, info) => {
    await page.addInitScript(theme => localStorage.setItem("orbis.appearance", theme), theme);
    await page.setViewportSize({ width, height: 900 });
    await page.goto("/documents");
    const groupRegion = page.getByRole("region", { name: group.name, exact: true });
    await expect(groupRegion.locator(".notebook-overview-card")).toHaveCount(3);
    await page.evaluate(() => document.fonts.ready);
    const overview = await groupRegion.evaluate(element => {
      const grid = element.querySelector(".notebook-overview-grid")!;
      const styles = getComputedStyle(grid);
      return { gap: styles.gap, columns: styles.gridTemplateColumns.split(" ").length, cards: [...element.querySelectorAll(".notebook-overview-card")].map(item => ({ width: item.getBoundingClientRect().width, height: item.getBoundingClientRect().height, radius: getComputedStyle(item).borderRadius })) };
    });
    expect(overview.gap).toBe("18px");
    expect(overview.cards.every(card => card.width > 0 && card.height > 0)).toBe(true);
    expect(overview.columns).toBe(width === 390 ? 1 : 4);
    expect((await new AxeBuilder({ page }).include(".notebook-overview").analyze()).violations).toEqual([]);
    const pinned = page.getByRole("region", { name: "置顶笔记本", exact: true });
    await expect(pinned.locator(".notebook-overview-card")).toHaveCount(1);
    const pinnedHeight = await pinned.locator(".notebook-overview-card").evaluate(element => element.offsetHeight);
    expect(pinnedHeight).toBeLessThan(overview.cards[0].height);
    await pinned.getByRole("button", { name: /^置顶笔记本/, expanded: true }).click();
    await expect(pinned.locator(".notebook-overview-card")).toHaveCount(0);
    await pinned.getByRole("button", { name: /^置顶笔记本/, expanded: false }).click();
    await pinned.getByRole("link", { name: notebooks[0].title, exact: true }).click();
    const cover = page.getByRole("article", { name: "笔记本首页" });
    await expect(cover).toBeVisible();
    await expect(cover.getByRole("link", { name: "开始使用", exact: true })).toBeVisible();
    const notebook = await cover.evaluate(element => {
      const header = element.querySelector(".notebook-page-header")!;
      const title = element.querySelector(".page-title")!;
      const artwork = header.querySelector("img[alt='']")!.getBoundingClientRect();
      return {
        radius: getComputedStyle(header).borderRadius,
        titleSize: getComputedStyle(title).fontSize,
        artworkWidth: artwork.width,
        rowHeight: element.querySelector(".document-main-row")!.getBoundingClientRect().height,
      };
    });
    const backdrop = page.locator(".notebook-home");
    await expect(backdrop).toHaveCSS("padding", width === 390 ? "12px" : "0px 28px 28px");
    if (width === 1280) expect((await cover.boundingBox())!.y).toBe(68);
    if (theme === "light") {
      await expect(backdrop).toHaveCSS("background-color", "rgb(255, 255, 255)");
      await expect(cover.locator(".notebook-page-header")).toHaveCSS("background-color", "rgb(244, 244, 245)");
    }
    expect(parseFloat(notebook.radius)).toBeGreaterThan(0);
    expect(notebook.titleSize).toBe(width === 390 ? "24px" : "26px");
    expect(notebook.artworkWidth > 0).toBe(width === 1280);
    expect(notebook.rowHeight).toBeGreaterThanOrEqual(44);
    const disclosure = cover.getByRole("button", { name: /子目录 开始使用/ });
    const expanded = await disclosure.getAttribute("aria-expanded");
    await disclosure.click();
    await expect(disclosure).toHaveAttribute("aria-expanded", expanded === "true" ? "false" : "true");
    expect(await page.locator(".workspace-main-area").evaluate(element => element.scrollWidth <= element.clientWidth)).toBe(true);
    if (width === 390) await page.getByRole("button", { name: "打开主导航", exact: true }).click();
    const sidebar = page.locator("#notebook-directory");
    await expect(sidebar).toBeVisible();
    const sidebarMetrics = await sidebar.evaluate(element => {
      const styles = (selector: string) => {
        const target = element.querySelector(selector)!;
        const css = getComputedStyle(target);
        return { width: target.getBoundingClientRect().width, height: target.getBoundingClientRect().height, padding: css.padding, margin: css.margin, fontSize: css.fontSize, fontWeight: css.fontWeight, lineHeight: css.lineHeight, letterSpacing: css.letterSpacing, color: css.color, background: css.backgroundColor, radius: css.borderRadius };
      };
      return { create: styles(".notebook-menu-create"), title: styles(".notebook-menu-title"), home: styles(".notebook-home-link"), row: styles(".document-context-row"), link: styles(".document-context-link"), disclosure: styles(".document-tree-disclosure"), tools: styles(".document-tree-tools button") };
    });
    expect(sidebarMetrics.create.width).toBeGreaterThanOrEqual(24);
    expect(sidebarMetrics.create.height).toBeGreaterThanOrEqual(24);
    expect(sidebarMetrics.title.height).toBeGreaterThanOrEqual(24);
    expect(sidebarMetrics.title.width).toBeGreaterThan(0);
    await expect(sidebar.locator(".notebook-menu-title")).toHaveText(notebooks[0].title);
    await expect(sidebar.locator(".notebook-menu-title .notebook-icon")).toHaveCount(0);
    const icon = cover.locator(".notebook-page-header .notebook-icon");
    await expect(icon).toBeVisible();
    const size = width === 390 ? 44 : 64;
    expect(await icon.boundingBox()).toMatchObject({ width: size, height: size });
    await expect(sidebar.getByRole("button", { name: "定位当前文档", exact: true })).toBeDisabled();

    const firstRow = sidebar.locator('[data-note-id="00000000-0000-4000-8000-000000000006"] > .document-context-row');
    const actions = firstRow.locator(".document-context-actions");
    await expect(actions).toHaveCSS("width", "0px");
    await firstRow.hover();
    if (theme === "light") await expect(firstRow).toHaveCSS("background-color", "rgb(242, 244, 247)");
    await expect.poll(() => actions.evaluate(element => element.getBoundingClientRect().width)).toBeGreaterThanOrEqual(48);
    await expect(firstRow.getByRole("button", { name: "新建子文档 开始使用", exact: true })).toBeVisible();
    await firstRow.getByRole("button", { name: "文档操作 开始使用", exact: true }).click();
    await page.mouse.move(width - 5, 850);
    await expect.poll(() => actions.evaluate(element => element.getBoundingClientRect().width)).toBeGreaterThanOrEqual(48);
    await expect(page.getByRole("menu", { name: "文档操作 开始使用", exact: true })).toBeVisible();
    await page.keyboard.press("Escape");
    await firstRow.getByRole("link", { name: "开始使用", exact: true }).focus();
    await expect.poll(() => actions.evaluate(element => element.getBoundingClientRect().width)).toBeGreaterThanOrEqual(48);
    if (width === 1280) {
      await page.getByRole("separator", { name: "调整笔记本目录宽度" }).press("Home");
      await firstRow.hover();
      await expect.poll(() => actions.evaluate(element => element.getBoundingClientRect().width)).toBeGreaterThanOrEqual(24);
      await expect(firstRow.getByRole("button", { name: "新建子文档 开始使用", exact: true })).toBeHidden();
    }
    expect((await new AxeBuilder({ page }).include("#notebook-directory").analyze()).violations).toEqual([]);
    await info.attach("layout-metrics", { body: JSON.stringify({ theme, width, overview, notebook, sidebar: sidebarMetrics }, null, 2), contentType: "application/json" });
  });
}

for (const theme of ["light", "dark"]) test(`document workbench ${theme} empty states retain readable text and creation entries`, async ({ page }) => {
  await page.addInitScript(theme => localStorage.setItem("orbis.appearance", theme), theme);
  await page.route(url => url.pathname.endsWith("/collections"), route => route.fulfill({ json: { code: "OK", message: "", request_id: "empty-layout", data: pageData([]) } }));
  await page.goto("/documents");
  await expect(page.getByRole("heading", { name: "还没有笔记本" })).toBeVisible();
  expect((await new AxeBuilder({ page }).include(".notebook-overview").analyze()).violations).toEqual([]);
  await expect(page.getByRole("region", { name: "置顶笔记本", exact: true })).toContainText("将笔记本设为常用");
});


test.describe("touch notebook directory", () => {
  test.use({ hasTouch: true, viewport: { width: 390, height: 900 } });
  for (const theme of ["light", "dark"]) test(`${theme} retains one operable menu target and every creation action`, async ({ page }) => {
    await page.addInitScript(theme => localStorage.setItem("orbis.appearance", theme), theme);
    await page.goto(`/collections/${notebooks[0].id}`);
    await page.getByRole("button", { name: "打开主导航", exact: true }).click();
    const sidebar = page.locator("#notebook-directory");
    const firstRow = sidebar.locator('[data-note-id="00000000-0000-4000-8000-000000000006"] > .document-context-row');
    await expect(firstRow).toBeVisible();
    await expect.poll(() => firstRow.locator(".document-context-actions").evaluate(element => element.getBoundingClientRect().width)).toBeGreaterThanOrEqual(24);
    await expect(firstRow.getByRole("button", { name: "新建子文档 开始使用", exact: true })).toBeHidden();
    const more = firstRow.getByRole("button", { name: "文档操作 开始使用", exact: true });
    expect((await more.boundingBox())!.width).toBeGreaterThanOrEqual(24);
    expect((await more.boundingBox())!.height).toBeGreaterThanOrEqual(24);
    await more.tap();
    const menu = page.getByRole("menu", { name: "文档操作 开始使用", exact: true });
    await expect(menu.getByRole("menuitem", { name: "新建子文档", exact: true })).toBeVisible();
    await expect(menu.getByRole("menuitem", { name: "重命名", exact: true })).toBeVisible();
    await expect(menu.getByRole("menuitem", { name: "归档", exact: true })).toBeVisible();
  });
});


test("notebook import retry retains the original operation and Markdown after an uncertain response", async ({ page }) => {
  const requests: Array<Record<string, unknown>> = [];
  await page.route(`**/collections/${notebooks[0].id}/imports/markdown`, async route => {
    expect(route.request().method()).toBe("POST");
    requests.push(route.request().postDataJSON());
    await route.fulfill({ status: 503, json: { code: "DOCUMENT_WRITE_RESULT_UNKNOWN", message: "导入结果尚未确认", request_id: "import-retry" } });
  });
  await page.goto(`/collections/${notebooks[0].id}`);
  const cover = page.getByRole("article", { name: "笔记本首页" });
  await expect(cover.getByRole("status", { name: "文档统计" })).toContainText("3 篇文档");
  await cover.getByRole("button", { name: "笔记本操作", exact: true }).click();
  await page.getByRole("menuitem", { name: "导入 Markdown", exact: true }).click();
  await cover.locator('input[type="file"]').setInputFiles({ name: "原始文档.md", mimeType: "text/markdown", buffer: Buffer.from("# 原始内容\n\n保留不确定操作的完整内容。") });
  await expect(cover.getByRole("button", { name: "导入操作", exact: true })).toBeVisible();
  await cover.getByRole("button", { name: "导入操作", exact: true }).click();
  const actions = page.getByRole("dialog", { name: "导入操作", exact: true });
  await actions.getByRole("button", { name: "重试导入", exact: true }).click();
  await expect.poll(() => requests.length).toBe(2);
  expect(requests[0]).toEqual({ operation_id: expect.stringMatching(/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i), title: "原始文档", markdown: "# 原始内容\n\n保留不确定操作的完整内容。", parent_id: null });
  expect(requests[1]).toEqual(requests[0]);
  await expect(actions.getByRole("button", { name: "重试导入", exact: true })).toBeEnabled();
  await expect(page).toHaveURL(`/collections/${notebooks[0].id}`);
});

test("notebook editing restores the stable actions trigger after every close path", async ({ page }) => {
  const updates: Array<Record<string, unknown>> = [];
  await page.route(`**/collections/${notebooks[0].id}`, async route => {
    if (route.request().method() !== "PATCH") return route.fallback();
    const payload = route.request().postDataJSON();
    updates.push(payload);
    await route.fulfill({ json: { code: "OK", message: "", request_id: "notebook-edit-focus", data: { ...notebooks[0], ...payload, metadata_version: 2 } } });
  });
  await page.goto(`/collections/${notebooks[0].id}`);
  const trigger = page.getByRole("article", { name: "笔记本首页" }).getByRole("button", { name: "笔记本操作", exact: true });

  for (const action of ["Escape", "取消", "关闭", "outside", "保存"]) {
    await trigger.click();
    await page.getByRole("menuitem", { name: "编辑笔记本", exact: true }).click();
    const editor = page.getByRole("dialog", { name: "编辑笔记本", exact: true });
    await expect(editor.getByRole("textbox", { name: "笔记本名称", exact: true })).toBeFocused();
    await editor.getByRole("textbox", { name: "笔记本名称", exact: true }).fill("修改后的笔记本");
    if (action === "Escape") await page.keyboard.press("Escape");
    else if (action === "outside") await page.mouse.click(5, 5);
    else await editor.getByRole("button", { name: action, exact: true }).click();
    await expect(editor).toBeHidden();
    await expect(trigger).toBeFocused();
  }

  expect(updates).toEqual([{ expected_version: 1, title: "修改后的笔记本", icon: null }]);
});

for (const activation of ["keyboard", "mouse"] as const) test(`notebook creation restores its focused opener after ${activation} activation`, async ({ page }, info) => {
  await page.setViewportSize({ width: 735, height: 423 });
  await page.goto("/documents");
  const opener = page.getByRole("button", { name: "新建笔记本", exact: true });
  const focusStages: Array<{ stage: string; tag: string | null; label: string | null; text: string | null }> = [];
  async function recordFocus(stage: string) {
    focusStages.push({ stage, ...await page.evaluate(() => {
      const active = document.activeElement;
      return { tag: active?.tagName ?? null, label: active?.getAttribute("aria-label") ?? null, text: active?.textContent?.trim().slice(0, 80) ?? null };
    }) });
  }
  try {
    await expect(opener).toBeEnabled();
    await opener.focus();
    await expect(opener).toBeFocused();
    await recordFocus("before-open");
    if (activation === "keyboard") await page.keyboard.press("Enter");
    else await opener.click();
    const dialog = page.getByRole("dialog", { name: "新建笔记本", exact: true });
    await expect(dialog.getByRole("textbox", { name: "笔记本名称", exact: true })).toBeFocused();
    await recordFocus("after-open");
    await page.keyboard.press("Escape");
    await expect(dialog).toBeHidden();
    await recordFocus("after-hidden");
    await expect(opener).toBeFocused();
    await recordFocus("restored");
  } finally {
    await info.attach("notebook-create-focus", { body: JSON.stringify({ activation, focusStages }, null, 2), contentType: "application/json" });
  }
});

test("empty notebook overview restores the actual creation opener through every dismissal", async ({ page }) => {
  await page.setViewportSize({ width: 735, height: 423 });
  await page.route("**/api/v1/**", async route => {
    if (!new URL(route.request().url()).pathname.endsWith("/collections")) return route.fallback();
    await route.fulfill({ json: { code: "OK", message: "", request_id: "empty-notebook-focus", data: { items: [], pagination: { page: 1, page_size: 20, total: 0 } } } });
  });
  await page.goto("/documents");
  const openers = page.getByRole("button", { name: "新建笔记本", exact: true });
  await expect(openers).toHaveCount(2);
  for (const opener of await openers.all()) for (const dismissal of ["Escape", "取消", "关闭", "outside"]) {
    await expect(opener).toBeEnabled();
    await opener.focus();
    await page.keyboard.press("Enter");
    const dialog = page.getByRole("dialog", { name: "新建笔记本", exact: true });
    await expect(dialog.getByRole("textbox", { name: "笔记本名称", exact: true })).toBeFocused();
    if (dismissal === "Escape") await page.keyboard.press("Escape");
    else if (dismissal === "outside") await page.mouse.click(5, 5);
    else await dialog.getByRole("button", { name: dismissal, exact: true }).click();
    await expect(dialog).toBeHidden();
    await expect(opener).toBeFocused();
  }
});

test("notebook group creation restores its focused opener after Escape", async ({ page }, info) => {
  await page.setViewportSize({ width: 735, height: 423 });
  await page.goto("/documents");
  const opener = page.getByRole("button", { name: "新建分组", exact: true });
  await expect(opener).toBeEnabled();
  await opener.focus();
  await expect(opener).toBeFocused();
  const before = await opener.evaluate(element => ({ tag: document.activeElement?.tagName, openerFocused: document.activeElement === element }));
  await page.keyboard.press("Enter");
  const dialog = page.getByRole("dialog", { name: "新建分组", exact: true });
  const input = dialog.getByRole("textbox", { name: "分组名称", exact: true });
  await expect(input).toBeFocused();
  const opened = await input.evaluate(element => ({ tag: document.activeElement?.tagName, inputFocused: document.activeElement === element }));
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  const closed = await page.evaluate(() => ({ tag: document.activeElement?.tagName, text: document.activeElement?.textContent?.trim().slice(0, 80) }));
  await info.attach("notebook-group-create-focus", { body: JSON.stringify({ before, opened, closed }, null, 2), contentType: "application/json" });
  await expect(opener).toBeFocused();
});

for (const theme of ["light", "dark"]) test(`profile ${theme} keeps responsive content and readable metadata`, async ({ page }, info) => {
  await page.addInitScript(theme => localStorage.setItem("orbis.appearance", theme), theme);
  const metrics = [];
  for (const width of [1280, 390]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto("/settings/account");
    const profile = page.getByRole("region", { name: "个人资料", exact: true });
    await expect(profile.getByRole("textbox", { name: "名称", exact: true })).toHaveValue(user.display_name);
    await expect(profile.getByRole("textbox", { name: "个人简介", exact: true })).toHaveValue(user.bio);
    await page.locator(".workspace-route-content").evaluate(element => Promise.all(element.getAnimations().map(animation => animation.finished)));
    expect((await new AxeBuilder({ page }).include(".workspace-route-content").analyze()).violations).toEqual([]);
    const form = await profile.locator("form").evaluate(element => ({ width: element.getBoundingClientRect().width, gap: getComputedStyle(element).gap }));
    expect(form.gap).toBe("24px");
    expect(form.width).toBeLessThanOrEqual(520);
    expect(await page.locator(".workspace-main-area").evaluate(element => element.scrollWidth <= element.clientWidth)).toBe(true);
    metrics.push({ theme, width, form });
  }
  await info.attach("profile-metrics", { body: JSON.stringify(metrics, null, 2), contentType: "application/json" });
});

for (const { theme, width } of [{ theme: "light", width: 1280 }, { theme: "dark", width: 390 }] as const) test(`media acceptance: documents ${theme} ${width} keeps cancelled creation and directory keyboard sessions`, async ({ page }, info) => {
  const writes: string[] = [];
  const evidence: Record<string, unknown> = { theme, width, forcedColors: "active", reducedMotion: "reduce", writes };
  page.on("request", request => { if (request.url().includes("/api/v1/") && request.method() !== "GET") writes.push(`${request.method()} ${new URL(request.url()).pathname}`); });
  await page.setViewportSize({ width, height: 900 });
  await page.addInitScript(theme => localStorage.setItem("orbis.appearance", theme), theme);
  await page.emulateMedia({ forcedColors: "active", reducedMotion: "reduce" });
  try {
    await page.goto("/documents");
    await expect(page.getByRole("heading", { name: "我的文档", exact: true })).toBeVisible();
    const opener = page.getByRole("button", { name: "新建笔记本", exact: true });
    await expect(opener).toBeEnabled();
    await opener.focus();
    evidence.overviewFocus = await expectVisibleKeyboardFocus(opener);
    await page.keyboard.press("Enter");
    const creation = page.getByRole("dialog", { name: "新建笔记本", exact: true });
    const name = creation.getByRole("textbox", { name: "笔记本名称", exact: true });
    evidence.createFocus = await expectVisibleKeyboardFocus(name);
    await page.keyboard.type("未提交的媒体笔记本");
    await expect(name).toHaveValue("未提交的媒体笔记本");
    evidence.createMotion = await expectNoContinuingMotion(creation);
    const createAxe = await new AxeBuilder({ page }).include('[role="dialog"]').analyze();
    expect(createAxe.violations).toEqual([]);
    await page.keyboard.press("Escape");
    await expect(creation).toBeHidden();
    evidence.restoredOverviewFocus = await expectVisibleKeyboardFocus(opener);
    await expect(page.locator(".notebook-overview-card")).toHaveCount(4);

    const notebookLink = page.getByRole("region", { name: "置顶笔记本", exact: true }).getByRole("link", { name: notebooks[0].title, exact: true });
    await notebookLink.focus();
    evidence.notebookLinkFocus = await expectVisibleKeyboardFocus(notebookLink);
    await page.keyboard.press("Enter");
    await expect(page).toHaveURL(`/collections/${notebooks[0].id}`);
    await expect(page.getByRole("article", { name: "笔记本首页", exact: true })).toBeVisible();
    if (width === 390) {
      const navigation = page.getByRole("button", { name: "打开主导航", exact: true });
      await navigation.focus();
      await page.keyboard.press("Enter");
    }
    const sidebar = page.locator("#notebook-directory");
    const disclosure = sidebar.getByRole("button", { name: /子目录 开始使用/ });
    await disclosure.focus();
    evidence.treeFocus = await expectVisibleKeyboardFocus(disclosure);
    const expanded = await disclosure.getAttribute("aria-expanded");
    await page.keyboard.press("Space");
    await expect(disclosure).toHaveAttribute("aria-expanded", expanded === "true" ? "false" : "true");
    const child = sidebar.getByRole("link", { name: "安装与配置", exact: true });
    if (expanded === "true") await expect(child).toBeHidden();
    else await expect(child).toBeVisible();
    const menuTrigger = sidebar.getByRole("button", { name: "文档操作 开始使用", exact: true });
    await menuTrigger.focus();
    evidence.menuTriggerFocus = await expectVisibleKeyboardFocus(menuTrigger);
    await page.keyboard.press("ArrowDown");
    const menu = page.getByRole("menu", { name: "文档操作 开始使用", exact: true });
    const createChild = menu.getByRole("menuitem", { name: "新建子文档", exact: true });
    evidence.menuPaint = await menu.evaluate(element => ({
      container: { color: getComputedStyle(element).color, background: getComputedStyle(element).backgroundColor, forcedColorAdjust: getComputedStyle(element).forcedColorAdjust },
      items: Array.from(element.querySelectorAll('[role="menuitem"]')).map(item => ({ text: item.textContent, focused: document.activeElement === item, highlighted: item.hasAttribute("data-highlighted"), color: getComputedStyle(item).color, background: getComputedStyle(item).backgroundColor, outline: getComputedStyle(item).outline, border: getComputedStyle(item).border, forcedColorAdjust: getComputedStyle(item).forcedColorAdjust })),
    }));
    evidence.menuItemFocus = await expectVisibleKeyboardFocus(createChild);
    await page.keyboard.press("Escape");
    await expect(menu).toBeHidden();
    evidence.restoredMenuFocus = await expectVisibleKeyboardFocus(menuTrigger);
    await page.keyboard.press("Enter");
    await expect(createChild).toBeFocused();
    await page.keyboard.press("Enter");
    const childCreation = page.getByRole("dialog", { name: "新建子文档", exact: true });
    const childTitle = childCreation.getByRole("textbox", { name: "文档标题", exact: true });
    evidence.childCreateFocus = await expectVisibleKeyboardFocus(childTitle);
    await page.keyboard.type("尚未创建的子文档");
    await expect(childTitle).toHaveValue("尚未创建的子文档");
    evidence.childCreateMotion = await expectNoContinuingMotion(childCreation);
    await page.keyboard.press("Escape");
    await expect(childCreation).toBeHidden();
    evidence.closedChildFocus = await expectVisibleKeyboardFocus(menuTrigger);
    evidence.directoryMotion = await expectNoContinuingMotion(sidebar);
    const directoryAxe = await new AxeBuilder({ page }).include("#notebook-directory").analyze();
    evidence.axe = { creation: createAxe.violations, directory: directoryAxe.violations };
    expect(directoryAxe.violations).toEqual([]);
    expect(writes).toEqual([]);
  } finally {
    await info.attach("documents-media-acceptance", { body: JSON.stringify(evidence, null, 2), contentType: "application/json" });
  }
});

test("opening a filtered second page reads the complete index before slicing", async ({ page }) => {
  const documents = Array.from({ length: 60 }, (_, index) => ({
    ...notes[0], id: `00000000-0000-4000-8000-${String(index + 1).padStart(12, "0")}`, title: `分页文档 ${index + 1}`,
  }));
  await page.route(url => url.pathname.startsWith("/api/") && url.pathname.endsWith("/documents"), route => {
    const params = new URL(route.request().url()).searchParams;
    const number = Number(params.get("page"));
    const size = Number(params.get("page_size"));
    return route.fulfill({ json: { code: "OK", message: "", request_id: "filtered-page", data: {
      items: documents.slice((number - 1) * size, number * size),
      pagination: { page: number, page_size: size, total: documents.length },
    } } });
  });
  await page.goto("/documents/recent?title=分页文档&page=2");
  await expect(page.getByRole("link", { name: /^分页文档 / }).first()).toHaveText("分页文档 21");
});

test("the shelf uses bounded notebook previews even for large workspaces", async ({ page }) => {
  const indexRequests: string[] = [];
  page.on("request", request => {
    if (new URL(request.url()).pathname.endsWith(`/workspaces/${workspace.id}/documents`)) indexRequests.push(request.url());
  });
  await page.route(url => url.pathname.endsWith("/collections") && url.searchParams.get("include_preview") === "true", route =>
    route.fulfill({ json: { code: "OK", message: "", request_id: "shelf-preview", data: pageData(notebooks.map(book => ({
      ...book, preview: book.id === notebooks[0].id
        ? { count: 2001, recent: notes.map(note => ({ ...note, sheet_id: null, board_id: null })) }
        : { count: 0, recent: [] },
    }))) } }));
  await page.goto("/documents");
  const card = page.getByRole("article").filter({ has: page.getByRole("heading", { name: notebooks[0].title }) }).first();
  await expect(card.getByText(/2001 项/)).toBeAttached();
  await expect(card.getByRole("link", { name: notes[0].title, exact: false })).toBeVisible();
  expect(indexRequests).toEqual([]);
});

test("header creation disables the sidebar entry for the same notebook", async ({ page }) => {
  let release!: () => void;
  const pending = new Promise<void>(resolve => { release = resolve; });
  const collectionPath = `/collections/${notebooks[0].id}/documents`;
  await page.route(url => url.pathname.endsWith(collectionPath), async route => {
    if (route.request().method() !== "POST") return route.fallback();
    await pending;
    await route.fulfill({ status: 503, json: { code: "SERVICE_UNAVAILABLE", message: "稍后重试", request_id: "create", data: null } });
  });
  await page.goto(`/collections/${notebooks[0].id}`);
  const sidebar = page.getByRole("button", { name: "创建内容", exact: true });
  const header = page.getByRole("button", { name: "新建内容", exact: true });
  await header.click();
  try {
    await page.getByRole("menuitem", { name: "文档", exact: true }).click();
    await expect(header).toBeDisabled();
    await expect(sidebar).toBeDisabled();
  } finally {
    release();
  }
  await expect(sidebar).toBeEnabled();
  await expect(header).toBeEnabled();
});
