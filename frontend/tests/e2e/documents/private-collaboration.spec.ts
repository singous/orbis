import { test, expect, type APIRequestContext } from "@playwright/test";
import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import {
  createCollection,
  createDocument,
  openWithSession,
  ownerSession,
  responseData,
  sessionHeaders,
  workspacePath,
  type TestSession,
} from "../helpers/api-fixtures";

async function findInvitation(directory: string, email: string): Promise<string | undefined> {
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const path = join(directory, entry.name);
    if (entry.isDirectory() && (entry.name === "outbox" || entry.name.startsWith("native-"))) {
      const token = await findInvitation(path, email);
      if (token) return token;
    } else if (entry.name.endsWith(".json")) {
      try {
        const mail = JSON.parse(await readFile(path, "utf8"));
        if (mail.recipient === email && mail.kind === "workspace_invitation") return mail.token;
      } catch {
        /* Other runtime files are unrelated to this fixture. */
      }
    }
  }
}

async function inviteViewer(request: APIRequestContext, owner: TestSession, space: TestSession["workspace"]): Promise<TestSession> {
  const email = `collaborator-${crypto.randomUUID()}@example.com`;
  await responseData(
    await request.post(`/api/v1/workspaces/${space.id}/invitations`, {
      headers: sessionHeaders(owner),
      data: { email, role: "viewer" },
    }),
  );
  const token = await findInvitation(process.env.ORBIS_E2E_DIR!, email);
  expect(token).toBeTruthy();
  const accepted = await responseData(
    await request.post("/api/v1/invitations/accept", {
      data: { token, password: "Private-document-test-2026!", display_name: "协作验收用户" },
    }),
  );
  return { ...accepted.session, user: accepted.user, workspace: { ...space, role: "viewer" } } as TestSession;
}

test("private drafts, shared presence, named history and document invitations", async ({ browser, request }) => {
  const owner = await ownerSession(request);
  const guestWorkspace = await responseData<TestSession["workspace"]>(
    await request.post("/api/v1/workspaces", { headers: sessionHeaders(owner), data: { name: "独立账号测试空间" } }),
  );
  const guest = await inviteViewer(request, owner, guestWorkspace);
  const collection = await createCollection(request, owner, "提交与协作验收");
  const doc = await createDocument(request, owner, collection.id, "协作文档");
  const blockId = crypto.randomUUID();
  await responseData(
    await request.post(workspacePath(owner, `/documents/${doc.id}/operations`), {
      headers: sessionHeaders(owner),
      data: {
        operation_id: crypto.randomUUID(),
        expected_version: doc.content_version,
        operations: [
          {
            type: "insert_blocks",
            parent_id: null,
            position: 0,
            blocks: [
              {
                id: blockId,
                type: "paragraph",
                props: {},
                content: [{ text: "共享正文", marks: [], href: null }],
                children: [],
              },
            ],
          },
        ],
      },
    }),
  );
  const authorContext = await browser.newContext(),
    guestContext = await browser.newContext();
  const author = await authorContext.newPage(),
    peer = await guestContext.newPage();
  try {
    await openWithSession(author, owner, `/documents/${doc.id}`);
    await expect(author.locator(".ProseMirror")).toBeVisible();
    await author.getByRole("button", { name: "分享", exact: true }).click();
    await author.getByLabel("用户名或邮箱").fill(String(guest.user.email));
    await author.getByRole("button", { name: "查找用户" }).click();
    await author.getByRole("combobox", { name: "邀请权限", exact: true }).click();
    await author.getByRole("option", { name: "可编辑", exact: true }).click();
    await author.getByRole("button", { name: "添加协作者 协作验收用户", exact: true }).click();
    await expect(author.getByLabel("当前协作者")).toContainText("协作验收用户");
    await expect(author.getByLabel("当前协作者")).toContainText("可编辑");
    await author.getByRole("button", { name: "关闭", exact: true }).click();
    await openWithSession(peer, guest, `/collaborating-documents/${doc.id}`);
    await expect(peer.locator(".ProseMirror")).toBeVisible();
    await expect(author.getByLabel("当前在线协作者")).toContainText("2 人在线");
    await peer.locator(".ProseMirror p").first().click();
    await peer.keyboard.press("End");
    await peer.keyboard.type("Private draft");
    await expect(peer.getByRole("status").filter({ hasText: "草稿已存本机" })).toBeVisible();
    await expect(author.locator(".orbis-collaborator-marker")).toContainText("正在编辑");
    await author.getByRole("button", { name: "查看在线协作者" }).click();
    await author.getByRole("button", { name: "跟随", exact: true }).click();
    await expect(author.getByRole("button", { name: "停止跟随" })).toHaveAttribute("aria-pressed", "true");
    await author.keyboard.press("Escape");
    await expect(author.locator(".ProseMirror")).not.toContainText("Private draft");
    const before = await responseData(
      await request.get(workspacePath(owner, `/documents/${doc.id}/content`), { headers: sessionHeaders(owner) }),
    );
    await peer.reload();
    await expect(peer.locator(".ProseMirror")).toContainText("Private draft");
    await expect(author.locator(".ProseMirror")).not.toContainText("Private draft");
    await peer.getByRole("button", { name: "提交更改", exact: true }).click();
    await expect(author.locator(".ProseMirror")).toContainText("Private draft");
    const after = await responseData(
      await request.get(workspacePath(owner, `/documents/${doc.id}/content`), { headers: sessionHeaders(owner) }),
    );
    expect(after.revision.version).toBe(before.revision.version + 1);
    expect(after.revision.author_id).toBe(guest.user.id);
    await author.getByRole("button", { name: "评论与历史" }).click();
    await author.getByRole("tab", { name: "历史版本" }).click();
    await author.getByRole("button", { name: "新建命名版本" }).click();
    await author.getByLabel("新版本名称").fill("评审稿");
    await author.getByRole("button", { name: "保存命名版本" }).click();
    await author.getByRole("button", { name: "查看修改记录" }).click();
    await expect(author.getByLabel("版本修改记录")).toContainText("协作验收用户");
    await author.getByRole("button", { name: new RegExp(`修订 ${after.revision.version}$`) }).click();
    await expect(author.getByLabel(`修订 ${after.revision.version} 的改动`)).toContainText("Private draft");
    await author.getByRole("button", { name: "关闭评论与历史" }).click();
    await author.getByRole("button", { name: "分享", exact: true }).click();
    await author.getByRole("button", { name: "创建邀请链接" }).click();
    const link = author.getByRole("textbox", { name: "协作邀请链接" });
    const oldLink = await link.inputValue();
    await author.getByRole("checkbox", { name: "加入需要审批" }).click();
    await expect(author.getByRole("checkbox", { name: "加入需要审批" })).toBeChecked();
    await author.getByRole("button", { name: "重置邀请链接" }).click();
    await author.getByRole("button", { name: "重置链接", exact: true }).click();
    await expect(link).not.toHaveValue(oldLink);
    const invalid = await request.post(`/api/v1${new URL(oldLink).pathname}/join`, { headers: sessionHeaders(guest) });
    expect(invalid.status()).toBe(404);
    // The account leaves, then requests access again through the new approval link.
    const newLink = await link.inputValue();
    await author.getByRole("region", { name: "当前协作者" }).getByRole("button", { name: "移除", exact: true }).click();
    await author.getByRole("alertdialog").getByRole("button", { name: "移除", exact: true }).click();
    await expect(author.getByRole("region", { name: "当前协作者" })).toContainText("协作者（0）");
    const denied = await request.get(workspacePath(owner, `/documents/${doc.id}/content`), {
      headers: sessionHeaders(guest),
    });
    expect(denied.status()).toBe(404);
    await peer.goto(newLink);
    await peer.getByRole("button", { name: "接受邀请" }).click();
    await expect(peer.getByText(/申请已提交/)).toBeVisible();
    await author.getByRole("button", { name: "同意", exact: true }).click();
    await peer.getByRole("button", { name: "检查审批结果" }).click();
    await expect(peer.locator(".ProseMirror")).toHaveAttribute("contenteditable", "false");
    await expect(peer.getByRole("button", { name: "提交更改" })).toHaveCount(0);
    const leaked = await request.get(workspacePath(owner, "/collections"), { headers: sessionHeaders(guest) });
    expect(leaked.status()).toBe(404);
  } finally {
    await authorContext.close();
    await guestContext.close();
  }
});

test("workspace viewers with a document editing grant upload attachments from the normal document route", async ({ page, request }) => {
  const owner = await ownerSession(request);
  const viewer = await inviteViewer(request, owner, owner.workspace);
  const collection = await createCollection(request, owner, "单文档附件上传");
  const doc = await createDocument(request, owner, collection.id, "附件测试");
  const path = workspacePath(owner, `/documents/${doc.id}`);
  await responseData(await request.put(`${path}/collaborators/${viewer.user.id}`, {
    headers: sessionHeaders(owner), data: { role: "editor" },
  }));

  await openWithSession(page, viewer, `/documents/${doc.id}`);
  const editor = page.getByRole("textbox", { name: "文档正文", exact: true });
  await expect(editor).toHaveAttribute("contenteditable", "true");
  const uploaded = page.waitForResponse(response => response.request().method() === "POST" && new URL(response.url()).pathname.endsWith("/assets"));
  await page.getByLabel("选择上传文件", { exact: true }).setInputFiles({
    name: "workspace-viewer.txt", mimeType: "text/plain", buffer: Buffer.from("document attachment"),
  });
  const result = await uploaded;
  expect(new URL(result.url()).pathname).toBe(`${path}/assets`);
  expect(result.status()).toBe(201);
  await expect(editor).toContainText("workspace-viewer.txt");
  await page.getByRole("button", { name: "提交更改", exact: true }).click();
  await expect.poll(async () => {
    const content = await responseData(await request.get(`${path}/content`, { headers: sessionHeaders(owner) }));
    return content.blocks.some((block: { type: string }) => block.type === "file");
  }).toBe(true);
});

test("an invited viewer can locate quoted text without write access", async ({ page, request }) => {
  const owner = await ownerSession(request);
  const separateWorkspace = await responseData<TestSession["workspace"]>(await request.post("/api/v1/workspaces", {
    headers: sessionHeaders(owner), data: { name: "划词评论读者" },
  }));
  const viewer = await inviteViewer(request, owner, separateWorkspace);
  const collection = await createCollection(request, owner, "文档评论权限");
  const doc = await createDocument(request, owner, collection.id, "带引文的文档");
  const path = workspacePath(owner, `/documents/${doc.id}`);
  const headers = sessionHeaders(owner);
  const blockId = crypto.randomUUID();
  await responseData(await request.put(path + "/content", { headers, data: {
    title: "带引文的文档", expected_version: doc.content_version, operation_id: crypto.randomUUID(),
    blocks: [{ id: blockId, type: "paragraph", props: {}, content: [{ text: "原文内容", marks: [], href: null }], children: [] }],
  } }));
  await responseData(await request.post(path + "/comments", { headers, data: {
    body: "已有讨论", anchor: { parts: [{ block_id: blockId, start: 0, quote: "原文" }] },
  } }));
  await responseData(await request.put(`${path}/collaborators/${viewer.user.id}`, { headers, data: { role: "viewer" } }));

  await openWithSession(page, viewer, `/collaborating-documents/${doc.id}`);
  await page.locator(".orbis-comment-highlight").click();
  const panel = page.getByRole("dialog", { name: "评论与历史" });
  await expect(panel.getByRole("article", { name: "选中的评论" })).toContainText("已有讨论");
  await expect(panel.getByLabel("新评论")).toHaveCount(0);
  await expect(panel.getByRole("button", { name: "回复评论" })).toHaveCount(0);
  await panel.getByRole("button", { name: "定位原文" }).click();
  await expect(panel).toBeHidden();
  await expect.poll(() => page.evaluate(() => window.getSelection()?.toString())).toBe("原文");
});
