import { expect, test } from "@playwright/test";
import { designCode, designedBlocks, documentEditorHTTP, documentId } from "../fixtures/document-editor";
import { installSession } from "../fixtures/session";

test("resizing the notebook directory preserves editing space and keyboard access to formats", async ({ page }) => {
  await installSession(page);
  const writes = await documentEditorHTTP(page);
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto(`/documents/${documentId}`);
  const toolbar = page.getByRole("toolbar", { name: "文档格式" });
  const insert = toolbar.getByRole("button", { name: "插入内容" });
  const more = toolbar.getByRole("button", { name: "更多格式" });
  const menu = page.getByRole("menu", { name: "更多格式" });
  const outline = page.getByRole("button", { name: "文档大纲", exact: true });
  const directory = page.getByRole("separator", { name: "调整笔记本目录宽度" });
  await expect(insert).toBeEnabled();
  await outline.press("Enter");
  await expect(page.getByRole("complementary", { name: "文档大纲" })).toBeVisible();
  await directory.press("End");
  await outline.press("Enter");
  const panel = page.getByRole("complementary", { name: "文档大纲" });
  await expect(panel).toBeVisible();
  const text = page.locator(".editor-canvas .ProseMirror");
  const withOutline = (await text.boundingBox())!;
  expect(withOutline.x).toBeGreaterThanOrEqual((await panel.boundingBox())!.x + (await panel.boundingBox())!.width);
  await page.getByRole("textbox", { name: "文档标题" }).click();
  await expect(panel).toBeHidden();
  expect((await text.boundingBox())!.width).toBe(withOutline.width);
  await outline.press("Enter");
  await expect(panel).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(outline).toBeFocused();

  for (const width of [1280, 1100, 1025]) {
    await page.setViewportSize({ width, height: 800 });
    await expect(more).toBeVisible();
    expect(await toolbar.evaluate(e => e.scrollWidth - e.clientWidth)).toBe(0);
    await more.press("ArrowRight");
    await expect(insert).toBeFocused();
  }
  await more.press("Enter");
  await expect(page.getByRole("menuitem", { name: "表格", exact: true })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(more).toBeFocused();
  await expect(menu).toBeHidden();
  await more.click();
  const italic = page.getByRole("menuitemcheckbox", { name: "斜体" });
  await expect(italic).not.toBeChecked();
  await italic.click();
  await expect(menu).toBeHidden();
  await expect(page.getByRole("textbox", { name: "文档正文", exact: true })).toBeFocused();
  await more.click();
  await expect(italic).toBeVisible();
  await expect(italic).toBeChecked();
  await italic.press("Escape");
  await expect(menu).toBeHidden();
  await expect(more).toBeFocused();
  await page.setViewportSize({ width: 1440, height: 900 });
  await directory.press("Home");
  await expect(more).toBeHidden();
  await expect(toolbar.getByRole("button", { name: "表格", exact: true })).toBeVisible();
  expect(writes).toEqual([]);
});

test("slow document content leaves metadata, formatting tools and outline visible", async ({ page }) => {
  await installSession(page);
  await documentEditorHTTP(page);
  let releaseContent!: () => void;
  const contentDelay = new Promise<void>(resolve => { releaseContent = resolve; });
  const contentPath = `/documents/${documentId}/children`;
  await page.route(url => url.pathname.endsWith(contentPath), async route => {
    await contentDelay;
    await route.fallback();
  });
  const contentRequest = page.waitForRequest(request => new URL(request.url()).pathname.endsWith(contentPath));
  await page.setViewportSize({ width: 1440, height: 900 });
  const title = page.getByRole("textbox", { name: "文档标题", exact: true });
  const toolbar = page.getByRole("toolbar", { name: "文档格式", exact: true });
  const insert = toolbar.getByRole("button", { name: "插入内容", exact: true });
  const outline = page.getByRole("complementary", { name: "文档大纲", exact: true });
  try {
    await page.goto(`/documents/${documentId}`);
    await contentRequest;
    await expect(title).toHaveValue("界面平台化设计");
    await expect(title).not.toBeEditable();
    await expect(insert).toBeDisabled();
    await expect(page.getByRole("button", { name: "文档大纲", exact: true })).toHaveCount(0);
    await expect(outline).toBeHidden();
    await expect(page.getByRole("status", { name: "正在打开文档…" })).toBeVisible();
  } finally {
    releaseContent();
  }
  await expect(title).toBeEditable();
  await expect(insert).toBeEnabled();
  await page.getByRole("button", { name: "文档大纲", exact: true }).press("Enter");
  await expect(outline.getByRole("button", { name: "协作与知识组织", exact: true })).toBeVisible();
});

for (const theme of ["light", "dark"]) test(`the notebook editor renders the designed blocks in ${theme}`, async ({ page, context }) => {
  await installSession(page);
  await page.addInitScript(theme => localStorage.setItem("orbis.appearance", theme), theme);
  await documentEditorHTTP(page, designedBlocks);
  await page.setViewportSize({ width: 1616, height: 1600 });
  await page.goto(`/documents/${documentId}`);
  const editor = page.locator(".editor-canvas .ProseMirror");
  const quote = editor.locator("blockquote");
  await expect(quote).toHaveCSS("padding", "8px 18px");
  await expect(quote).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
  await expect(quote).toHaveCSS("border-left-width", "3px");
  await expect(page.locator(".editor-title")).toHaveCSS("font-family", /Geist Variable/);
  await expect(editor.locator("h2").first()).toHaveCSS("font-family", /JetBrains Mono Variable/);
  await expect(editor.locator("th").first()).toHaveCSS("font-family", /JetBrains Mono Variable/);
  await expect(editor.locator("code").first()).toHaveCSS("font-family", /JetBrains Mono Variable/);
  await expect(editor.locator(".orbis-code-toolbar button").first()).toHaveCSS("font-family", /Geist Variable/);
  await expect(editor.locator("h2").first()).toHaveCSS("font-weight", "600");
  await expect(editor.locator("h2").first()).toHaveCSS("font-size", "21px");
  await expect(editor.getByRole("checkbox").first()).toHaveCSS("border-radius", "5px");
  await expect(editor.locator(".content-table-scroll")).toHaveCSS("border-radius", "18px");
  await expect(editor.locator("th").first()).toHaveCSS("height", "40px");
  await expect(editor.locator("td").first()).toHaveCSS("border-top-left-radius", "14px");
  await expect(editor.locator("td").first()).toHaveCSS("border-right-width", "0px");
  await expect(editor.locator(".orbis-code")).toHaveCSS("border-radius", "12px");
  await expect(editor.locator(".orbis-code pre")).toHaveCSS("line-height", "24px");
  await expect(editor.locator(".orbis-code code")).toHaveText(designCode, { useInnerText: true });
  const image = editor.locator("[data-image-placeholder]");
  await expect(image).toHaveCSS("min-height", "122px");
  await expect(image).toHaveCSS("border-radius", "6px");
  await expect(editor.getByRole("link", { name: "Orbis · 编辑器交互规范" })).toHaveCSS("color", theme === "light" ? "rgb(48, 95, 157)" : "rgb(159, 195, 246)");
  if (theme === "light") {
    await context.grantPermissions(["clipboard-read", "clipboard-write"]);
    await editor.getByRole("button", { name: "复制代码", exact: true }).click();
    await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toBe(designCode);
    const chooser = page.waitForEvent("filechooser");
    await image.getByRole("button", { name: "点击上传图片" }).click();
    const picker = await chooser;
    expect(await picker.element().getAttribute("accept")).toMatch(/image\/png/);
    await picker.setFiles([]);
    const url = "https://example.test/design-image.png";
    await page.route(url, route => route.fulfill({ status: 200, contentType: "image/svg+xml", body: '<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16"/>' }));
    await page.evaluate(value => navigator.clipboard.writeText(value), url);
    await image.getByRole("textbox", { name: "图片链接" }).focus();
    await page.keyboard.press("ControlOrMeta+v");
    await expect(editor.locator(".orbis-media img")).toHaveAttribute("src", url);
  }
});

test("document header shows the real offline state and toggles the outline", async ({ page, context }) => {
  await installSession(page);
  const writes = await documentEditorHTTP(page);
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.goto(`/documents/${documentId}`);
  await expect(page.getByRole("textbox", { name: "文档标题" })).toHaveValue("界面平台化设计");
  await expect(page.getByRole("toolbar", { name: "文档格式" })).toBeVisible();

  const outline = page.getByRole("complementary", { name: "文档大纲", exact: true });
  const toggle = page.getByRole("button", { name: "文档大纲", exact: true });
  const panel = page.locator(".editor-outline");
  const layout = page.locator(".editor-layout");
  const body = layout.locator(".ProseMirror");
  await expect(body.getByRole("heading", { name: "协作与知识组织", exact: true })).toBeVisible();
  await expect(toggle).toHaveAttribute("aria-expanded", "false");
  await expect(outline).toBeHidden();
  const collapsed = (await body.boundingBox())!;
  const rail = layout.locator(".editor-outline-rail");
  expect((await rail.boundingBox())!.width).toBe(0);
  await toggle.hover();
  await expect(outline.getByRole("button", { name: "协作与知识组织", exact: true })).toBeVisible();
  await expect(panel).toHaveCSS("position", "absolute");
  await expect(panel).not.toHaveCSS("box-shadow", "none");
  await expect.poll(() => panel.evaluate(element => {
    const viewport = element.closest(".document-scroll-region")!.getBoundingClientRect();
    const card = element.getBoundingClientRect();
    return Math.max(Math.abs(card.top - viewport.top), Math.abs(card.bottom - viewport.bottom));
  })).toBeLessThanOrEqual(1);
  expect((await body.boundingBox())!.x).toBe(collapsed.x);
  expect((await body.boundingBox())!.width).toBe(collapsed.width);
  await page.mouse.move(collapsed.x + 300, collapsed.y + 10);
  await expect(outline).toBeHidden();
  await toggle.hover();
  await outline.getByRole("button", { name: "固定大纲" }).click();
  await page.mouse.move(collapsed.x + 300, collapsed.y + 10);
  await expect(outline).toBeVisible();
  await expect(panel).toHaveCSS("position", "static");
  await expect.poll(async () => (await rail.boundingBox())!.width).toBeGreaterThanOrEqual(168);
  const pinned = (await body.boundingBox())!;
  expect(pinned.x).toBeGreaterThan(collapsed.x);
  expect(pinned.width).toBeLessThanOrEqual(collapsed.width);
  await outline.getByRole("button", { name: "收起大纲" }).click();
  await expect(outline).toBeHidden();
  await expect(toggle).toHaveAttribute("aria-expanded", "false");
  await expect(toggle).toBeFocused();
  await expect.poll(async () => (await rail.boundingBox())!.width).toBe(0);
  await expect.poll(async () => (await body.boundingBox())?.width).toBeCloseTo(collapsed.width, 1);
  await toggle.press("Space");
  await expect(outline).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(outline).toBeHidden();

  const save = page.locator(".document-save-state");
  await expect(save).toHaveText("已保存");
  try {
    await context.setOffline(true);
    await expect(save).toHaveText("已离线");
  } finally {
    await context.setOffline(false);
  }
  await expect(save).toHaveText("已保存");
  expect(writes).toEqual([]);
});

for (const touch of [false, true]) test.describe(touch ? "touch document canvas" : "desktop document canvas", () => {
  test.use({ hasTouch: touch });
  for (const theme of ["light", "dark"]) test(`keeps title and content gutters in ${theme}`, async ({ page }) => {
    await page.addInitScript(theme => localStorage.setItem("orbis.appearance", theme), theme);
    await page.routeWebSocket(url => url.pathname === "/" && url.searchParams.has("token"), () => {});
    await page.goto("/__ui");
    await page.evaluate(async () => {
      const source = await (await fetch("/src/main.tsx")).text();
      const reactURL = source.match(/from\s*["']([^"']*\/react\.js[^"']*)["']/)![1];
      const domURL = source.match(/from\s*["']([^"']*react-dom_client\.js[^"']*)["']/)![1];
      const headingURL = "/src/features/documents/editor/DocumentEditorHeading.tsx";
      const chromeURL = "/src/features/documents/editor/document-chrome.ts";
      const [{ default: React }, { default: ReactDOM }, { DocumentEditorHeading }, chrome] = await Promise.all([import(reactURL), import(domURL), import(headingURL), import(chromeURL)]);
      const host = document.createElement("div");
      host.dataset.testid = "document-canvas-preview";
      host.className = "grid w-full justify-items-center";
      document.body.append(host);
      function Heading() {
        const [title, onTitleChange] = React.useState("文档标题");
        return React.createElement(DocumentEditorHeading, { title, onTitleChange });
      }
      ReactDOM.createRoot(host).render(React.createElement("article", { className: chrome.editorCanvasClassName },
        React.createElement("button", { type: "button" }, "标题前的操作"),
        React.createElement(Heading),
        React.createElement("div", { "data-testid": "document-body-preview" }, "正文起点"),
      ));
    });
    const host = page.getByTestId("document-canvas-preview");
    const title = host.getByRole("textbox", { name: "文档标题", exact: true });
    await expect(title).toBeVisible();
    for (const width of [1280, 900, 640, 390]) {
      await page.setViewportSize({ width, height: 900 });
      await expect(title).toHaveAttribute("data-slot", "input");
      await expect(title).toBeEditable();
      const inset = await title.evaluate(element => getComputedStyle(element).paddingLeft);
      expect(parseFloat(inset)).toBeGreaterThan(0);
      await expect(host.getByTestId("document-body-preview")).toHaveCSS("margin-left", inset);
      await expect(host.locator("article")).toHaveCSS("padding-bottom", width <= 640 ? "52px" : width <= 1023 ? "64px" : "0px");
      expect(await host.evaluate(element => element.scrollWidth <= element.clientWidth)).toBe(true);
    }
    const assertEmbeddedFocus = async () => {
      await expect(title).toBeFocused();
      await expect(title).toHaveCSS("border-width", "0px");
      await expect(title).toHaveCSS("box-shadow", "none");
      await expect(title).toHaveCSS("outline-style", "none");
      await expect.poll(() => title.evaluate(el => getComputedStyle(el).caretColor !== getComputedStyle(el).color)).toBe(true);
    };
    await title.click();
    await assertEmbeddedFocus();
    await host.getByRole("button", { name: "标题前的操作", exact: true }).focus();
    await page.keyboard.press("Tab");
    await assertEmbeddedFocus();
    await host.getByTestId("document-body-preview").evaluate(element => element.classList.add("orbis-tiptap"));
    const contentCSS = "/src/features/documents/editor/blocks/block-selection.css";
    await page.evaluate(url => import(url), contentCSS);
    const contentGutter = await title.evaluate(element => getComputedStyle(element).paddingLeft);
    await expect(host.getByTestId("document-body-preview")).toHaveCSS("margin-left", contentGutter);
    await title.fill("原生标题输入");
    await expect(title).toHaveValue("原生标题输入");
  });
});
