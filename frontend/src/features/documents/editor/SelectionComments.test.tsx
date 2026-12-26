import { Editor } from "@tiptap/core";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, it, vi } from "vitest";
import { clearToasts } from "../../../shared/ui/Toast";
import { SelectionComments } from "./SelectionComments";
import { tiptapExtensions } from "./tiptap-extensions";
import { toTiptapDocument } from "./tiptap-model";

vi.mock("../../collaboration/queries", () => ({ useOpenAnchoredComments: () => ({}) }));

let editor: Editor;
afterEach(() => {
  cleanup();
  const root = editor.view.dom.parentElement; editor.destroy();
  root?.remove();
  clearToasts();
  vi.restoreAllMocks();
});

function select(canComment: boolean) {
  const element = document.createElement("div");
  document.body.append(element);
  editor = new Editor({
    element,
    extensions: tiptapExtensions,
    content: toTiptapDocument({ schema_version: 2, editor: "blocknote", blocks: [{
      id: "intro", type: "paragraph", content: [{ type: "text", text: "测试选区内容" }], props: {}, children: [],
    }] }),
  });
  const onDiscuss = vi.fn();
  const view = render(<SelectionComments noteId="note" editor={editor} panelOpen={false} canComment={canComment} onDiscuss={onDiscuss} />);
  const node = editor.view.dom.querySelector("p")!.firstChild!;
  document.getSelection()!.setBaseAndExtent(node, 2, node, 4);
  fireEvent(document, new Event("selectionchange"));
  return { onDiscuss, view };
}

it("only shows the two selection actions and passes an exact anchor without editing the document", async () => {
  const { onDiscuss: discuss } = select(true);
  const before = editor.state.doc;
  const toolbar = await screen.findByRole("dialog", { name: "选区操作" });
  expect(within(toolbar).getAllByRole("button")).toHaveLength(2);
  fireEvent.click(within(toolbar).getByRole("button", { name: "划词评论" }));
  expect(discuss).toHaveBeenCalledWith({ anchor: { parts: [expect.objectContaining({ block_id: "intro", quote: "选区", start: 2 })] } });
  expect(editor.state.doc).toBe(before);
});

it("allows a viewer to copy the selected words without exposing comment actions", async () => {
  const user = userEvent.setup();
  select(false);
  const copy = await screen.findByRole("button", { name: "复制" });
  expect(screen.queryByRole("button", { name: "划词评论" })).toBeNull();
  await user.click(copy);
  expect(await navigator.clipboard.readText()).toBe("选区");
  await waitFor(() => expect(copy).not.toBeInTheDocument());
});

it("leaves the document untouched when browsing comments without an active quote", () => {
  const { view, onDiscuss } = select(true);
  const dispatch = vi.spyOn(editor.view, "dispatch");
  view.rerender(<SelectionComments noteId="note" editor={editor} panelOpen active={{ comments: [] }} canComment onDiscuss={onDiscuss} />);
  view.rerender(<SelectionComments noteId="note" editor={editor} panelOpen={false} canComment onDiscuss={onDiscuss} />);
  expect(dispatch).not.toHaveBeenCalled();
});
