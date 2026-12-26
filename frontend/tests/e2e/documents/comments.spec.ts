import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import { createCollection, createDocument, openWithSession, ownerSession, responseData, sessionHeaders, workspacePath } from "../helpers/api-fixtures";

async function openDocument(page: Page, request: APIRequestContext) {
  const session = await ownerSession(request);
  const collection = await createCollection(request, session, "评论验收 " + crypto.randomUUID());
  const doc = await createDocument(request, session, collection.id, "评审草案");
  const path = workspacePath(session, `/documents/${doc.id}`);
  const headers = sessionHeaders(session);
  const blocks = ["A😀 请核对交付日期", "再核对负责人"].map(text => ({
    id: crypto.randomUUID(), type: "paragraph", props: {}, content: [{ text, marks: [], href: null }], children: [],
  }));
  await responseData(await request.put(path + "/content", { headers, data: {
    title: "评审草案", expected_version: doc.content_version, operation_id: crypto.randomUUID(), blocks,
  } }));
  await openWithSession(page, session, `/documents/${doc.id}`);
  await expect(page.getByRole("textbox", { name: "文档正文" })).toContainText("核对交付日期");
  return { path, headers, blocks };
}

async function selectQuote(page: Page, start: number, end: number, lastBlock = 0) {
  await page.locator(".ProseMirror").evaluate((root, range) => {
    const blocks = root.querySelectorAll("p");
    (root as HTMLElement).focus();
    const native = window.getSelection()!;
    native.setBaseAndExtent(blocks[0].firstChild!, range.start, blocks[range.lastBlock].firstChild!, range.end);
  }, { start, end, lastBlock });
  await page.getByRole("button", { name: "划词评论", exact: true }).click();
}

test("whole-document and selected-text discussions survive reload and resolve independently", async ({ page, request }) => {
  const { path, headers } = await openDocument(page, request);
  const panel = page.getByRole("dialog", { name: "评论与历史" });
  const open = page.getByRole("button", { name: "评论与历史", exact: true });
  const close = panel.getByRole("button", { name: "关闭评论与历史" });
  await open.click();
  await panel.getByLabel("新评论", { exact: true }).fill("整篇可进入评审");
  await panel.getByRole("button", { name: "发表评论" }).click();
  await expect(panel.getByText("整篇可进入评审")).toBeVisible();
  await close.click();

  await selectQuote(page, 5, 3, 1);
  await expect(panel.locator("blockquote")).toHaveText("核对交付日期\n再核对");
  await panel.getByLabel("评论所选文字").fill("两处需要确认");
  await panel.getByRole("button", { name: "发表评论" }).click();
  await expect(panel.getByText("两处需要确认")).toBeVisible();
  const toggle = page.getByRole("button", { name: "评论", exact: true });
  await expect(toggle).toHaveAttribute("aria-expanded", "true");
  await toggle.click();
  await expect(panel).toBeHidden();
  await toggle.click();
  await expect(panel.getByText("两处需要确认")).toBeVisible();
  await toggle.click();
  await page.reload();
  const marks = page.locator(".ProseMirror .orbis-comment-highlight");
  await expect(marks).toHaveText(["核对交付日期", "再核对"]);
  await marks.first().click();
  const thread = panel.getByRole("article", { name: "选中的评论" });
  await expect(thread).toContainText("两处需要确认");
  await thread.getByRole("button", { name: "回复评论" }).click();
  await thread.getByLabel("回复内容").fill("已核对");
  await thread.getByRole("button", { name: "发送回复" }).click();
  await expect(panel.getByText("已核对", { exact: true })).toBeVisible();

  await page.setViewportSize({ width: 390, height: 844 });
  await thread.getByRole("button", { name: "定位原文" }).click();
  await expect(panel).toBeHidden();
  await expect.poll(() => page.evaluate(() => window.getSelection()?.toString())).toContain("核对交付日期");
  await open.click();
  await panel.getByRole("article").filter({ has: page.getByText("两处需要确认", { exact: true }) })
    .getByRole("button", { name: "解决讨论" }).click();
  await close.click();
  await expect(marks).toHaveCount(0);
  const content = await responseData(await request.get(path + "/content", { headers }));
  expect(content.revision.version).toBe(2);
});

test("quoted comments follow a shifted phrase and retain the excerpt when the source is deleted", async ({ page, request }) => {
  const { path, headers, blocks } = await openDocument(page, request);
  await selectQuote(page, 5, 7);
  await page.getByLabel("评论所选文字").fill("核对哪一项？");
  await page.getByRole("button", { name: "发表评论" }).click();
  await expect(page.getByText("核对哪一项？")).toBeVisible();
  await page.getByRole("button", { name: "评论", exact: true }).click();

  blocks[0].content[0].text = "新增前言 A😀 请核对交付日期";
  await responseData(await request.put(path + "/content", { headers, data: {
    title: "评审草案", expected_version: 2, operation_id: crypto.randomUUID(), blocks,
  } }));
  await page.reload();
  await expect(page.locator(".ProseMirror .orbis-comment-highlight")).toHaveText("核对");
  await responseData(await request.put(path + "/content", { headers, data: {
    title: "评审草案", expected_version: 3, operation_id: crypto.randomUUID(), blocks: blocks.slice(1),
  } }));
  await page.reload();
  await expect(page.getByRole("textbox", { name: "文档正文" })).toContainText("再核对负责人");
  await page.getByRole("button", { name: "评论与历史", exact: true }).click();
  const panel = page.getByRole("dialog", { name: "评论与历史" });
  await expect(panel.locator("blockquote")).toHaveText("核对");
  await panel.getByRole("button", { name: "定位原文" }).click();
  await expect(panel.getByText("当前正文已无法定位这段引文。")).toBeVisible();
  await expect(page.locator(".ProseMirror .orbis-comment-highlight")).toHaveCount(0);
});

test("selection comments keep unpublished text private and preserve the failed draft", async ({ page, request }) => {
  const { path, headers } = await openDocument(page, request);
  const metadata = await responseData(await request.get(path, { headers }));
  test.skip(!metadata.private_commits, "The runtime publishes document edits immediately");
  const body = page.getByRole("textbox", { name: "文档正文" });
  await body.locator("p").first().click();
  await page.keyboard.insertText("私有草稿");
  await expect(body.locator("p").first()).toContainText("私有草稿");
  const text = await body.locator("p").first().innerText();
  const start = text.indexOf("私有草稿");
  await selectQuote(page, start, start + "私有草稿".length);
  const panel = page.getByRole("dialog", { name: "评论与历史" });
  await expect(panel.locator("blockquote")).toHaveText("私有草稿");
  const draft = panel.getByLabel("评论所选文字");
  await expect(draft).toBeFocused();
  await draft.fill("准备分享");
  const rejected = page.waitForResponse(response => response.url().endsWith("/comments") && response.request().method() === "POST");
  await panel.getByRole("button", { name: "发表评论" }).click();
  expect((await rejected).status()).toBe(409);
  await expect(draft).toHaveValue("准备分享");
  const result = await responseData(await request.get(path + "/comments", { headers }));
  expect(result.items).toEqual([]);
});

test("clicking a shared highlight opens every discussion at that character", async ({ page, request }) => {
  const { path, headers, blocks } = await openDocument(page, request);
  for (const [body, quote, start] of [["第一条意见", "核对", 4], ["第二条意见", "核对", 4], ["部分重叠", "对交", 5]] as const) {
    await responseData(await request.post(path + "/comments", { headers, data: {
      body, anchor: { parts: [{ block_id: blocks[0].id, quote, start }] },
    } }));
  }
  await page.reload();
  await page.locator(".orbis-comment-highlight").filter({ hasText: /^对$/ }).click();
  const focused = page.getByRole("dialog").getByRole("article", { name: "选中的评论" });
  await expect(focused).toHaveCount(3);
  for (const body of ["第一条意见", "第二条意见", "部分重叠"]) {
    await expect(focused.filter({ hasText: body })).toBeVisible();
  }
});
