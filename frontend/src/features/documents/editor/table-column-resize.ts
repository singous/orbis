import type { NodeViewRendererProps } from "@tiptap/core";
import { TableView } from "@tiptap/extension-table";
import type { Node as PMNode } from "@tiptap/pm/model";
import { closeHistory } from "@tiptap/pm/history";
import { TableMap } from "@tiptap/pm/tables";
import type { EditorView, ViewMutationRecord } from "@tiptap/pm/view";

const MIN_WIDTH = 64;
const MAX_WIDTH = 2000; // 与服务端 MaxGridColumnWidth 一致。
const clamp = (width: number) => Math.min(MAX_WIDTH, Math.max(MIN_WIDTH, Math.round(width)));

// 优先从右邻列借用宽度。右邻列已到下限，或拖动末列时，允许表格横向滚动。
export function resizeColumns(start: number[], index: number, delta: number) {
  const widths = start.slice();
  if (!delta) return widths;
  const width = clamp(start[index] + delta);
  widths[index] = width;
  if (index + 1 < widths.length) widths[index + 1] = clamp(start[index + 1] + start[index] - width);
  return widths;
}

// 按逻辑列而非 DOM 下标写回。跨行单元格只更新一次，跨列单元格保留完整宽度数组。
export function applyColumnWidths(view: EditorView, pos: number, table: PMNode, widths: number[]) {
  if (!view.editable || view.state.doc.nodeAt(pos) !== table) return;
  const map = TableMap.get(table);
  if (map.width !== widths.length || widths.some(w => !Number.isInteger(w) || w < 1 || w > MAX_WIDTH)) return;
  const tr = view.state.tr;
  const seen = new Set<number>();
  map.map.forEach((offset, slot) => {
    if (seen.has(offset)) return;
    seen.add(offset);
    const cell = table.nodeAt(offset);
    if (!cell) return;
    const column = slot % map.width;
    const next = widths.slice(column, column + cell.attrs.colspan);
    if (next.some((width, i) => cell.attrs.colwidth?.[i] !== width)) {
      tr.setNodeAttribute(pos + 1 + offset, "colwidth", next);
    }
  });
  if (!tr.docChanged) return;
  tr.setNodeAttribute(pos, "columnWidths", widths);
  view.dispatch(closeHistory(tr));
}

/** 表格内部预览只改 colgroup。正文事务和协作同步只在松手后发生。 */
export class DocumentTableView extends TableView {
  private cancel?: () => void;

  constructor(private props: NodeViewRendererProps, minWidth: number) {
    super(props.node, minWidth);
    this.dom.className = "content-table-scroll";
    for (const [key, value] of Object.entries(props.HTMLAttributes)) {
      if (key === "style") this.table.style.cssText += ";" + value;
      else this.table.setAttribute(key, String(value));
    }
    this.table.style.tableLayout = this.table.style.width ? "fixed" : "";
    this.table.addEventListener("pointerdown", this.start);
  }

  update(node: PMNode) {
    if (node !== this.node) this.cancel?.();
    if (!node.sameMarkup(this.node)) return false;
    // 自动列与固定列之间切换时，清除旧 col 上互斥的样式。
    if (node.firstChild !== this.node.firstChild) {
      for (const col of this.colgroup.children) col.removeAttribute("style");
    }
    super.update(node);
    this.table.style.tableLayout = this.table.style.width ? "fixed" : "";
    return true;
  }

  ignoreMutation(mutation: ViewMutationRecord) {
    // 参考线位于可编辑的 tbody 之外，避免 DOM 观察器把预览误判成内容编辑。
    if (mutation.type === "childList" && mutation.target === this.dom) {
      return [...mutation.addedNodes, ...mutation.removedNodes].every(n => n instanceof HTMLElement && n.classList.contains("document-column-guide"));
    }
    if (mutation.type === "attributes" && mutation.target instanceof HTMLElement && mutation.target.classList.contains("document-column-guide")) return true;
    return super.ignoreMutation(mutation);
  }

  destroy() {
    this.cancel?.();
    this.table.removeEventListener("pointerdown", this.start);
  }

  private start = (event: PointerEvent) => {
    const { view, getPos } = this.props;
    if (!view.editable || this.cancel || event.button !== 0 || event.isPrimary === false) return;
    const cell = event.target instanceof Element ? event.target.closest("th,td") : null;
    if (!(cell instanceof HTMLTableCellElement) || cell.closest("table") !== this.table) return;
    const row = cell.parentElement;
    if (!row || (row !== this.table.rows[0] && (cell.tagName !== "TH" || row.querySelector("td")))) return;
    const edge = cell.getBoundingClientRect();
    if (Math.min(Math.abs(event.clientX - edge.left), Math.abs(event.clientX - edge.right)) > 6) return;

    const cols = Array.from(this.colgroup.children) as HTMLTableColElement[];
    const boxes = cols.map(col => col.getBoundingClientRect());
    const index = boxes.findIndex(box => Math.abs(box.right - event.clientX) <= 6);
    if (index < 0) return;
    // 取整列边界而非单列宽度，防止小数舍入累积出多余的横向滚动条。
    const origin = boxes[0].left;
    const initial = boxes.map(box => Math.min(MAX_WIDTH, Math.max(1, Math.round(box.right - origin) - Math.round(box.left - origin))));
    const table = this.node;
    const root = this.table;
    const original = [root, ...cols].map(el => el.style.cssText);
    const win = root.ownerDocument.defaultView!;
    const { pointerId, clientX } = event;
    event.preventDefault();
    event.stopPropagation();
    root.setPointerCapture(pointerId);
    const listeners = new AbortController();
    const options = { signal: listeners.signal, capture: true };
    const guide = root.ownerDocument.createElement("span");
    guide.className = "document-column-guide";
    guide.contentEditable = "false";
    guide.setAttribute("aria-hidden", "true");
    const startX = root.offsetLeft + initial.slice(0, index).reduce((sum, w) => sum + w, 0);
    guide.style.transform = `translateX(${startX + initial[index] - 1}px)`;
    this.dom.append(guide);
    let frame = 0;
    let delta = 0;
    let painted = false;
    const preview = () => {
      frame = 0;
      const widths = resizeColumns(initial, index, delta);
      guide.style.transform = `translateX(${startX + widths[index] - 1}px)`;
      root.style.tableLayout = "fixed";
      root.style.width = widths.reduce((sum, w) => sum + w, 0) + "px";
      root.style.minWidth = "";
      if (!painted) {
        cols.forEach((col, i) => { col.style.width = widths[i] + "px"; });
        painted = true;
      } else {
        cols[index].style.width = widths[index] + "px";
        if (cols[index + 1]) cols[index + 1].style.width = widths[index + 1] + "px";
      }
    };
    const finish = (commit: boolean) => {
      listeners.abort();
      this.cancel = undefined;
      win.cancelAnimationFrame(frame);
      if (root.hasPointerCapture(pointerId)) root.releasePointerCapture(pointerId);
      root.removeAttribute("data-resizing");
      guide.remove();
      [root, ...cols].forEach((el, i) => { el.style.cssText = original[i]; });
      if (!commit || !delta || view.isDestroyed || !view.editable) return;
      const pos = getPos();
      if (typeof pos !== "number") return;
      const scrollLeft = this.dom.scrollLeft;
      applyColumnWidths(view, pos, table, resizeColumns(initial, index, delta));
      const wrapper = view.nodeDOM(pos);
      if (wrapper instanceof HTMLElement) wrapper.scrollLeft = scrollLeft;
    };
    this.cancel = () => finish(false);
    root.setAttribute("data-resizing", "");
    win.addEventListener("pointermove", e => {
      if (e.pointerId !== pointerId) return;
      delta = Math.round(e.clientX - clientX);
      if (!frame) frame = win.requestAnimationFrame(preview);
    }, options);
    win.addEventListener("pointerup", e => {
      if (e.pointerId !== pointerId) return;
      delta = Math.round(e.clientX - clientX);
      finish(true);
    }, options);
    const abort = (e: PointerEvent) => { if (e.pointerId === pointerId) finish(false); };
    root.addEventListener("lostpointercapture", abort, options);
    win.addEventListener("pointercancel", abort, options);
    win.addEventListener("blur", this.cancel, options);
    win.addEventListener("keydown", e => {
      if (e.key !== "Escape") return;
      e.preventDefault();
      e.stopPropagation();
      finish(false);
    }, options);
  };
}
