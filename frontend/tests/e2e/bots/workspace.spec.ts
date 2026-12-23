import { expect, test, type APIRequestContext } from "@playwright/test";
import { createCollection, createDocument, openWithSession, ownerSession, responseData, sessionHeaders, workspacePath } from "../helpers/api-fixtures";

async function createPersonalBot(request: APIRequestContext) {
  const session = await ownerSession(request);
  const name = "研究员 " + crypto.randomUUID().slice(0, 6);
  const receipt = await responseData<{ bot_id: string }>(await request.post(workspacePath(session, "/bots"), {
    headers: sessionHeaders(session),
    data: { operation_id: crypto.randomUUID(), name, role: "资料核对", avatar: "sprout", instructions: "只使用指定资料" },
  }));
  return { session, botId: receipt.bot_id, name };
}

test("create, edit, choose primary and restore an archived Bot", async ({ request, page }) => {
  const { session } = await createPersonalBot(request);
  const name = "周报助理 " + crypto.randomUUID().slice(0, 6);
  await openWithSession(page, session, "/bots");
  await page.getByRole("button", { name: "新建 Bot" }).click();
  const modal = page.getByRole("dialog");
  await modal.getByRole("button", { name: "项目助理" }).click();
  await modal.getByLabel("名称").fill(name);
  await modal.getByRole("button", { name: "花瓣" }).click();
  await modal.getByRole("button", { name: "创建 Bot" }).click();
  await expect(page.getByRole("heading", { name, exact: true })).toBeVisible();
  const menu = page.getByRole("button", { name: "管理 Bot" });
  await menu.click();
  await page.getByRole("menuitem", { name: "设为主 Bot" }).click();
  const roster = page.getByRole("region", { name: "Bot 名册" });
  await expect(roster.getByRole("link").first()).toContainText(name);
  await menu.click();
  await page.getByRole("menuitem", { name: "编辑 Bot" }).click();
  await modal.getByLabel("职责").fill("版本交付");
  await modal.getByRole("button", { name: "保存修改" }).click();
  await expect(page.getByRole("region", { name: "新任务" })).toContainText("版本交付");
  await menu.click();
  await page.getByRole("menuitem", { name: "归档 Bot" }).click();
  await expect(roster.getByText(name)).toHaveCount(0);
  await page.getByRole("link", { name: "已归档" }).click();
  await roster.getByText(name).click();
  await page.getByRole("button", { name: "恢复 Bot" }).click();
  await expect(page.getByRole("heading", { name, exact: true })).toBeVisible();
  await expect(menu).toBeVisible();
});

test("keep materials and follow-ups across reloads without starting inference", async ({ page, request }) => {
  const { session, botId } = await createPersonalBot(request);
  const checks: string[] = [];
  page.on("request", request => {
    if (request.url().includes("/bot-operations/") || new URL(request.url()).pathname.endsWith("/runs")) checks.push(request.url());
  });
  const title = "验收清单 " + crypto.randomUUID().slice(0, 6);
  const book = await createCollection(request, session, title);
  const doc = await createDocument(request, session, book.id, title);
  const bot = `/bots/${botId}`;
  const body = "检查已完成的项目";
  await openWithSession(page, session, bot);
  await page.getByRole("button", { name: "添加文档" }).click();
  await page.getByRole("searchbox", { name: "搜索参考文档" }).fill(title);
  await page.getByRole("dialog").getByRole("button", { name: new RegExp(title) }).first().click();
  await page.getByRole("button", { name: "确认选择" }).click();
  const input = page.getByRole("textbox", { name: "任务内容" });
  await input.fill(body);
  await page.reload();
  await expect(input).toHaveValue(body);
  await expect(page.getByRole("button", { name: "移除 " + title })).toBeVisible();
  await page.getByRole("button", { name: "保存任务" }).click();
  await expect(page.getByRole("heading", { name: body })).toBeVisible();
  const main = page.getByRole("region", { name: "任务详情" });
  await expect(main.getByRole("link", { name: new RegExp(title) })).toHaveAttribute("href", "/documents/" + doc.id);
  const message = page.getByRole("textbox", { name: "补充说明" });
  await message.fill("未验收的单列");
  await message.press("Control+Enter");
  await expect(main.getByRole("list", { name: "任务说明" }).getByText("未验收的单列", { exact: true })).toBeVisible();
  await page.reload();
  await expect(message).toHaveValue("");
  await expect(main.getByText("未验收的单列", { exact: true })).toHaveCount(1);
  await page.getByRole("button", { name: "修改任务" }).click();
  await page.getByRole("textbox", { name: "修改内容" }).fill("核对已验收的项目");
  await page.getByRole("button", { name: "保存修改" }).click();
  await expect(page.getByRole("heading", { name: "核对已验收的项目" })).toBeVisible();
  await expect(page.getByRole("link", { name: "核对已验收的项目" })).toBeVisible();
  await page.getByRole("button", { name: "修改第 1 条补充说明" }).click();
  await page.getByRole("textbox", { name: "修改内容" }).fill("未验收项放到待办清单");
  await page.getByRole("button", { name: "保存修改" }).click();
  await expect(main).toContainText("未验收项放到待办清单");
  await page.getByRole("button", { name: "查看简报" }).click();
  await expect(page.getByRole("dialog")).toContainText("只使用指定资料");
  await expect(page.getByRole("link", { name: "设置默认模型" })).toHaveAttribute("href", "/plugins/model-providers");
  await expect(page.getByRole("button", { name: "生成一次回复" })).toHaveCount(0);
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "管理文档" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "移除 " + title }).click();
  await page.getByRole("button", { name: "确认选择" }).click();
  await expect(main.getByRole("link", { name: new RegExp(title) })).toHaveCount(0);
  await page.getByRole("button", { name: "取消任务" }).click();
  await expect(message).toHaveCount(0);
  await page.getByRole("button", { name: "重新打开任务" }).click();
  await expect(message).toBeVisible();
  await expect(main).toContainText("确认生成后才会调用模型");
  expect(checks).toHaveLength(0);
});

test("a document opens a private Bot draft with just its reference", async ({ request, page }) => {
  const { session } = await createPersonalBot(request);
  const book = await createCollection(request, session, "项目资料 " + Date.now());
  const doc = await createDocument(request, session, book.id, "离线编辑说明");
  await openWithSession(page, session, "/documents/" + doc.id);
  await page.getByRole("button", { name: "更多文档操作" }).click();
  await page.getByRole("menuitem", { name: "创建 Bot 任务" }).click();
  await expect(page.getByRole("button", { name: "移除 离线编辑说明" })).toBeVisible();
  await expect(page.getByRole("textbox", { name: "任务内容" })).toHaveValue("");
  await expect(page.getByRole("button", { name: "保存任务" })).toBeDisabled();
});

test("retrying an unacknowledged save does not duplicate the task", async ({ request, page }) => {
  const { session, botId } = await createPersonalBot(request);
  await openWithSession(page, session, "/bots/" + botId);
  const body = "网络恢复后核对一次";
  const ids: string[] = [];
  await page.route("**/bot-operations/*", route => route.abort("failed"));
  await page.route("**/bots/*/tasks", async route => {
    if (route.request().method() !== "POST") return route.continue();
    ids.push(route.request().postDataJSON().operation_id);
    const result = await route.fetch();
    if (ids.length === 1) return route.abort("failed");
    await route.fulfill({ response: result });
  });
  await page.getByRole("textbox", { name: "任务内容" }).fill(body);
  await page.getByRole("button", { name: "保存任务" }).click();
  await expect(page.getByRole("button", { name: "重试保存" })).toBeEnabled();
  await page.reload();
  await page.getByRole("button", { name: "重试保存" }).click();
  await expect(page.getByRole("heading", { name: body })).toBeVisible();
  await expect(page.getByRole("link", { name: body })).toHaveCount(1);
  expect(ids).toEqual([ids[0], ids[0]]);
});

test("after a lost response retrieve the receipt without a second write", async ({ request, page }) => {
  const { session, botId } = await createPersonalBot(request);
  const taskPath = workspacePath(session, `/bots/${botId}/tasks`);
  const saved = await responseData<{ task_id: string }>(await request.post(taskPath, {
    headers: sessionHeaders(session), data: { operation_id: crypto.randomUUID(), bot_version: 1, body: "检查发布范围", document_ids: [] },
  }));
  await openWithSession(page, session, `/bots/${botId}?task=${saved.task_id}`);
  const input = page.getByRole("textbox", { name: "补充说明" });
  let writes = 0;
  let offline = true;
  await page.route("**/bot-operations/*", route => offline ? route.abort("failed") : route.continue());
  await page.route("**/tasks/*/messages", async route => {
    writes++;
    const result = await route.fetch();
    expect(result.ok()).toBe(true);
    await route.abort("failed");
  });
  await input.fill("只列已验收项");
  await page.getByRole("button", { name: "保存补充" }).click();
  await expect(page.getByRole("button", { name: "重试保存" })).toBeEnabled();
  offline = false;
  await page.reload();
  await expect(page.getByRole("list", { name: "任务说明" })).toContainText("只列已验收项");
  await expect(input).toHaveValue("");
  expect(writes).toBe(1);
});

test("the mobile drawer, empty input and cancelled task remain usable at narrow widths", async ({ page, request }) => {
  const { session, botId } = await createPersonalBot(request);
  await page.setViewportSize({ width: 360, height: 780 });
  await page.emulateMedia({ colorScheme: "dark", reducedMotion: "reduce" });
  await openWithSession(page, session, "/bots/" + botId);
  const input = page.getByRole("textbox", { name: "任务内容" });
  await expect(input).toBeVisible();
  await page.getByRole("button", { name: "打开主导航" }).click();
  await expect(page.getByRole("navigation", { name: "Bot 导航" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(input).toBeVisible();
  await input.fill("整理项目计划\n" + "a".repeat(250));
  await page.getByRole("button", { name: "保存任务" }).click();
  await expect(page.getByRole("heading", { name: "整理项目计划" })).toBeVisible();
  await page.getByRole("button", { name: "查看简报" }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toContainText("整理项目计划");
  expect(await dialog.evaluate(node => node.scrollWidth <= node.clientWidth + 1)).toBe(true);
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "取消任务" }).click();
  await expect(page.getByRole("button", { name: "重新打开任务" })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test("brief preview fetches only requested committed excerpts", async ({ page, request }) => {
  const { session, botId } = await createPersonalBot(request);
  const book = await createCollection(request, session, "交办 " + Date.now());
  const doc = await createDocument(request, session, book.id, "评审记录");
  const headers = sessionHeaders(session);
  const quote = "验收日期仍未确定。";
  await responseData(await request.put(workspacePath(session, `/documents/${doc.id}/content`), {
    headers, data: { operation_id: crypto.randomUUID(), title: doc.title, expected_version: 1, blocks: [
      { id: crypto.randomUUID(), type: "paragraph", content: [{ text: quote }] },
    ] },
  }));
  const receipt = await responseData<{ task_id: string }>(await request.post(workspacePath(session, `/bots/${botId}/tasks`), {
    headers, data: { operation_id: crypto.randomUUID(), bot_version: 1, body: "检查结论", document_ids: [doc.id] },
  }));
  const contexts: string[] = [];
  page.on("request", req => { if (req.url().includes("/context?version=")) contexts.push(req.url()); });
  await openWithSession(page, session, `/bots/${botId}?task=${receipt.task_id}`);
  const preview = page.getByRole("button", { name: "查看简报" });
  await expect(preview).toBeVisible();
  expect(contexts).toHaveLength(0);
  await preview.click();
  const dialog = page.getByRole("dialog");
  await dialog.getByText("查看已提交的原文节选").click();
  await expect(dialog).toContainText(quote);
  expect(contexts).toHaveLength(1);
  await page.keyboard.press("Escape");
  const latest = await responseData(await request.get(workspacePath(session, `/collections/${book.id}`), { headers }));
  await responseData(await request.put(workspacePath(session, `/documents/${doc.id}/archive`), {
    headers, data: { archived: true, expected_directory_version: latest.directory_version },
  }));
  await preview.click();
  await expect(dialog).toContainText("1 篇参考文档已不可用");
  await expect(dialog).not.toContainText(quote);
  await expect(dialog).not.toContainText(doc.title);
  expect(contexts).toHaveLength(2);
  await page.keyboard.press("Escape");
  await expect(page.getByRole("region", { name: "任务详情" })).not.toContainText(doc.title);
});

test("preview saves one draft, never executes and is consumed before reload", async ({ request, page }) => {
  const { session, botId } = await createPersonalBot(request);
  const calls: string[] = [];
  page.on("request", r => { if (r.method() === "POST" && /\/(tasks|runs)$/.test(new URL(r.url()).pathname)) calls.push(new URL(r.url()).pathname); });
  await page.setViewportSize({ width: 320, height: 700 });
  await openWithSession(page, session, "/bots/" + botId);
  const review = page.getByRole("button", { name: "预览发送" });
  await expect(review).toBeDisabled();
  await page.getByRole("textbox", { name: "任务内容" }).fill("先核对后生成");
  await review.click();
  const dialog = page.getByRole("dialog", { name: "任务简报" });
  await expect(dialog).toContainText("先核对后生成");
  await expect(dialog).toContainText("当前空间没有可用的默认语言模型");
  await expect(dialog.getByRole("button", { name: "生成一次回复" })).toHaveCount(0);
  await page.keyboard.press("Escape");
  await page.reload();
  await expect(page.getByRole("heading", { name: "先核对后生成" })).toBeVisible();
  await expect(dialog).toHaveCount(0);
  expect(calls).toEqual([workspacePath(session, "/bots/" + botId + "/tasks")]);
});
