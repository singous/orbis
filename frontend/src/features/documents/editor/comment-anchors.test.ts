import { Editor } from "@tiptap/core";
import { afterEach, expect, it } from "vitest";
import type { OrbisBlock } from "../../content/blocks";
import { captureCommentAnchor, locateCommentAnchor } from "./comment-anchors";
import { tiptapExtensions } from "./tiptap-extensions";
import { toTiptapDocument } from "./tiptap-model";

const editors: Editor[] = [];
afterEach(() => { editors.splice(0).forEach(editor => editor.destroy()); });

function doc(...blocks: OrbisBlock[]) {
  const editor = new Editor({
    extensions: tiptapExtensions,
    content: toTiptapDocument({ schema_version: 2, editor: "blocknote", blocks }),
  });
  editors.push(editor);
  return editor.state.doc;
}

function paragraph(id: string, text: string): OrbisBlock {
  return { id, type: "paragraph", content: [{ type: "text", text }], props: {}, children: [] };
}

it("quotes across styled runs, a hard break and a nested list item using Unicode offsets", () => {
  const body = doc({
    ...paragraph("first", ""), content: [{ type: "text", text: "😀甲" }, { type: "text", text: "乙\n丙", styles: { bold: true } }],
    children: [{ ...paragraph("second", "丁戊"), type: "bulletListItem" }],
  });
  let from = 0, to = 0;
  body.descendants((node, pos) => {
    if (node.text === "😀甲") from = pos + "😀".length;
    if (node.text === "丁戊") to = pos + 1;
  });
  const anchor = captureCommentAnchor(body, from, to);
  expect(anchor.parts).toMatchObject([{ block_id: "first", start: 1, quote: "甲乙\n丙" }, { block_id: "second", start: 0, quote: "丁" }]);
  expect(locateCommentAnchor(body, anchor)).toEqual([{ from, to: from + 4 }, { from: to - 1, to }]);
});

it("locates a repeated word at its captured offset and does not guess between shifted matches", () => {
  const body = doc(paragraph("a", "word word"));
  const anchor = captureCommentAnchor(body, 6, 10);
  expect(locateCommentAnchor(body, anchor)).toEqual([{ from: 6, to: 10 }]);
  expect(locateCommentAnchor(doc(paragraph("a", "new word word")), anchor)).toBeUndefined();
  expect(locateCommentAnchor(doc(paragraph("b", "word word")), anchor)).toBeUndefined();
  expect(locateCommentAnchor(doc(paragraph("a", "12345word word")), anchor)).toBeUndefined();
  expect(locateCommentAnchor(doc(paragraph("a", "new word")), anchor)).toBeUndefined();
});

it("keeps equal words in different cells distinct", () => {
  const body = doc({ id: "table", type: "table", props: {}, children: [], content: {
    type: "tableContent", rows: [{ cells: ["重复", "重复"] }],
  } });
  let pos = 0;
  body.descendants((node, offset) => { if (node.text === "重复") pos = offset; });
  const anchor = captureCommentAnchor(body, pos, pos + 2);
  expect(anchor.parts).toMatchObject([{ block_id: "table", cell: { row: 0, column: 1 }, start: 0, quote: "重复" }]);
  expect(locateCommentAnchor(body, anchor)).toEqual([{ from: pos, to: pos + 2 }]);
});
