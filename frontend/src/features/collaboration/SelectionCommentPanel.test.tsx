import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen, within, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useRef, useState } from "react";
import { EditorLayout, EditorOutlineStore } from "../documents/editor/EditorLayout";
import { EditorToolbarFrame } from "../documents/editor/EditorToolbarHost";
import { useDocumentDiscussion } from "../documents/editor/use-document-discussion";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { authStore } from "../../shared/auth/auth-store";
import { clearToasts } from "../../shared/ui/Toast";
import { NOTE_ID, USER_ID, NEXT_ID, COMMENT_ID, comment, http, page, response, session } from "./collaboration.test-utils";
import type { DiscussionTarget } from "./schemas";
import SelectionCommentPanel from "./SelectionCommentPanel";

const anchor = { parts: [{ block_id: NOTE_ID, start: 0, quote: "请核对" }] };
const quoted = { ...comment("评论原文"), note_id: NOTE_ID, anchor };
let client: QueryClient;

beforeEach(() => {
  authStore.getState().setSession(session);
  client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
});
afterEach(() => {
  cleanup();
  client.clear();
  clearToasts();
  authStore.getState().clearSession();
  vi.unstubAllGlobals();
});

function Fixture({ canComment = true }: { canComment?: boolean }) {
  const [target, setTarget] = useState<DiscussionTarget>(canComment ? { anchor } : { comments: [quoted] });
  return <QueryClientProvider client={client}>
    <SelectionCommentPanel docked noteId={NOTE_ID} target={target} canManage={false} canComment={canComment}
      currentUserId={USER_ID} onClose={() => {}} onCreated={item => setTarget({ comments: [item] })} />
  </QueryClientProvider>;
}

it("keeps the selected quote when posting fails, retries it and shows its replies without document comments", async () => {
  const user = userEvent.setup();
  let reject = true;
  const requests = http((_url, init) => {
    if (init.method !== "POST") return response(page([{ ...comment("整篇文档"), id: NOTE_ID }]));
    const input = JSON.parse(String(init.body));
    if (reject) return response(null, 409, "原文已变更");
    return response(input.parent_id
      ? { ...comment(input.body), id: NEXT_ID, parent_id: input.parent_id }
      : { ...quoted, body: input.body }, 201);
  });
  render(<Fixture />);
  const composer = screen.getByLabelText("评论所选文字");
  expect(composer).toHaveFocus();
  await user.type(composer, "确认交期");
  const send = screen.getByRole("button", { name: "发表评论" });
  await user.click(send);
  await waitFor(() => expect(send).toBeEnabled());
  expect(composer).toHaveValue("确认交期");
  reject = false;
  await user.click(send);
  const thread = await screen.findByRole("article", { name: "选中的评论" });
  expect(thread).toHaveTextContent("请核对");
  expect(thread).toHaveTextContent("确认交期");
  expect(screen.queryByText("整篇文档")).toBeNull();
  await user.click(within(thread).getByRole("button", { name: "回复评论" }));
  await user.type(screen.getByLabelText("回复内容"), "已确认");
  await user.click(screen.getByRole("button", { name: "发送回复" }));
  expect(await screen.findByText("已确认")).toBeVisible();
  expect(requests.filter(r => r.method === "POST").map(r => r.body)).toEqual([
    { body: "确认交期", anchor }, { body: "确认交期", anchor }, { body: "已确认", parent_id: COMMENT_ID },
  ]);
});

it("keeps highlighted discussions read-only for viewers", async () => {
  http(() => response(page([quoted])));
  render(<Fixture canComment={false} />);
  expect(await screen.findByText("评论原文")).toBeInTheDocument();
  expect(screen.queryByRole("textbox")).toBeNull();
  expect(screen.queryByRole("button", { name: "回复评论" })).toBeNull();
});

function EditorWithComments() {
  const [store] = useState(() => new EditorOutlineStore());
  const discussion = useDocumentDiscussion(NOTE_ID, null, useRef(null), false);
  return <EditorToolbarFrame>
    <EditorLayout outlineStore={store} commentToggle={discussion.commentToggle}
      comments={discussion.rail && { ...discussion.rail, canManage: false, currentUserId: USER_ID }}>
      <article className="editor-canvas">文档正文</article>
    </EditorLayout>
  </EditorToolbarFrame>;
}

it("toggles a selection-only list from the formatting bar without replacing the editor or showing a second tab", async () => {
  const user = userEvent.setup();
  const requests = http(() => response(page([quoted, { ...comment("全文评论"), id: NEXT_ID }])));
  render(<QueryClientProvider client={client}><EditorWithComments /></QueryClientProvider>);
  const trigger = screen.getByRole("button", { name: "评论", expanded: false });
  const body = screen.getByText("文档正文");
  expect(trigger.closest(".document-format-bar")).not.toBeNull();
  expect(trigger.closest(".document-scroll-region")).toBeNull();
  await user.click(trigger);
  expect(await screen.findByText(quoted.body)).toBeVisible();
  const rail = screen.getByRole("dialog", { name: "评论与历史" });
  expect(trigger).toHaveAttribute("aria-controls", rail.id);
  expect(trigger).toHaveAttribute("aria-expanded", "true");
  expect(within(rail).queryByText("全文评论")).not.toBeInTheDocument();
  expect(within(rail).queryByRole("heading", { name: "评论" })).not.toBeInTheDocument();
  await user.click(trigger);
  expect(trigger).toHaveAttribute("aria-expanded", "false");
  expect(rail).not.toBeInTheDocument();
  expect(screen.getByText("文档正文")).toBe(body);
  await user.click(trigger);
  await user.keyboard("{Escape}");
  expect(trigger).toHaveFocus();
  expect(trigger).toHaveAttribute("aria-expanded", "false");
  expect(requests.every(request => request.method === "GET")).toBe(true);
});
