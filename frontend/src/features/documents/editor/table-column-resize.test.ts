import { Editor } from "@tiptap/core";
import { afterEach, expect, it, vi } from "vitest";
import type { NoteBlocksV2, OrbisTableContent } from "../../content/blocks";
import { applyColumnWidths, resizeColumns } from "./table-column-resize";
import { tiptapExtensions } from "./tiptap-extensions";
import { fromTiptapDocument, toTiptapDocument } from "./tiptap-model";

const text = (value: string) => [{ type: "text" as const, text: value }];
const grid: OrbisTableContent = {
  type: "tableContent", headerRows: 1, headerCols: 0, columnWidths: [null, null, null],
  rows: [
    { cells: [{ type: "tableCell", props: { colspan: 2 }, content: text("合并表头") }, text("备注")] },
    { cells: [{ type: "tableCell", props: { rowspan: 2 }, content: text("版本") }, text("甲"), text("乙")] },
    { cells: [text("丙"), text("丁")] },
  ],
};
const blocks: NoteBlocksV2 = { schema_version: 2, editor: "blocknote", blocks: [
  { id: "t", type: "table", props: {}, content: grid, children: [] },
] };
let editor: Editor;
function open() {
  editor = new Editor({ extensions: tiptapExtensions, content: toTiptapDocument(blocks) });
  return editor.view;
}
afterEach(() => { editor?.destroy(); vi.restoreAllMocks(); });

it("balances adjacent widths, permits overflow and caps the last column at the server limit", () => {
  expect(resizeColumns([100, 140, 240], 1, 50)).toEqual([100, 190, 190]);
  expect(resizeColumns([100, 140, 240], 1, -900)).toEqual([100, 64, 316]);
  expect(resizeColumns([100, 140, 240], 1, 200)).toEqual([100, 340, 64]);
  expect(resizeColumns([100, 140, 240], 2, 3000)).toEqual([100, 140, 2000]);
});

it("persists logical widths through merged rows, undo, redo and remount", () => {
  const view = open();
  const initial = editor.state.doc;
  const widths = [100, 140, 230];
  const update = vi.fn();
  editor.on("update", update);
  applyColumnWidths(view, 0, initial.firstChild!, widths);
  expect(update).toHaveBeenCalledOnce();
  const table = editor.state.doc.firstChild!;
  expect(table.attrs.columnWidths).toEqual(widths);
  expect(table.child(0).child(0).attrs.colwidth).toEqual([100, 140]);
  expect(table.child(2).child(0).attrs.colwidth).toEqual([140]);
  const saved = fromTiptapDocument(editor.state.doc);
  expect(saved.blocks[0].content).toMatchObject({ columnWidths: widths, rows: grid.rows });
  expect(editor.commands.undo()).toBe(true);
  expect(editor.state.doc.eq(initial)).toBe(true);
  expect(editor.commands.redo()).toBe(true);
  editor.commands.setContent(toTiptapDocument(saved));
  const cols = editor.view.dom.querySelectorAll("col");
  expect([...cols].map(col => col.style.width)).toEqual(["100px", "140px", "230px"]);
});

it("ignores stale or read-only targets", () => {
  const view = open();
  const table = editor.state.doc.firstChild!;
  editor.setEditable(false);
  applyColumnWidths(view, 0, table, [120, 130, 140]);
  expect(editor.state.doc.firstChild).toBe(table);
  editor.setEditable(true);
  applyColumnWidths(view, 0, table, [121, 131, 141]);
  applyColumnWidths(view, 0, table, [122, 132, 142]);
  expect(editor.state.doc.firstChild!.attrs.columnWidths).toEqual([121, 131, 141]);
});

it("previews on header drag only; Escape restores automatic layout and pointerup commits once", async () => {
  const view = open();
  const table = view.dom.querySelector("table")!;
  const header = table.rows[0].cells[0], body = table.rows[1].cells[0];
  const widths = [100.4, 99.3, 152.3];
  let x = 0;
  table.querySelectorAll("col").forEach((col, i) => {
    vi.spyOn(col, "getBoundingClientRect").mockReturnValue(new DOMRect(x, 0, widths[i], 80));
    x += widths[i];
  });
  vi.spyOn(header, "getBoundingClientRect").mockReturnValue(new DOMRect(0, 0, 199.7, 40));
  vi.spyOn(body, "getBoundingClientRect").mockReturnValue(new DOMRect(0, 40, 100.4, 40));
  Object.assign(table, { setPointerCapture: vi.fn(), hasPointerCapture: () => false });
  const update = vi.fn();
  editor.on("update", update);
  const pointer = (type: string, clientX: number, target: EventTarget = window) =>
    target.dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, pointerId: 2, isPrimary: true, clientX }));
  pointer("pointerdown", 100, body);
  pointer("pointerdown", 90, header);
  expect(table.setPointerCapture).not.toHaveBeenCalled();
  pointer("pointerdown", 200, header);
  pointer("pointermove", 232);
  await new Promise(requestAnimationFrame);
  expect(table.style.width).toBe("352px");
  expect(view.dom.querySelector(".document-column-guide")).not.toBeNull();
  expect(update).not.toHaveBeenCalled();
  window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
  expect(table.style.width).toBe("");
  expect(view.dom.querySelector(".document-column-guide")).toBeNull();
  expect(view.dom.contains(header)).toBe(true);
  pointer("pointerup", 232);
  expect(update).not.toHaveBeenCalled();
  pointer("pointerdown", 200, header);
  pointer("pointerup", 232);
  expect(update).toHaveBeenCalledOnce();
  expect(editor.state.doc.firstChild!.attrs.columnWidths).toEqual([100, 132, 120]);
});
