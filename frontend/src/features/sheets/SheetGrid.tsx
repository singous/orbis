import "./grid.css";
import { SheetSummary } from "./SheetSummary";
import { ConfirmAction } from "../../shared/ui/ConfirmAction";
import { DraftActions } from "../../shared/ui/DraftActions";
import { Button } from "@orbis/ui/button";
import { Checkbox } from "@orbis/ui/checkbox";
import { LoadingState } from "../../shared/ui/LoadingState";

import { useViewScroll } from "./use-view-scroll";
import { useVirtualizer } from "@tanstack/react-virtual";
import { ChevronDown, Expand, GripVertical, Plus } from "@orbis/ui/icons";
import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type CSSProperties,
} from "react";
import type { AuthRequestOptions } from "../../shared/auth/use-auth-request";
import { newUUID } from "../../shared/ids";
import { registerPendingNavigation } from "../../shared/navigation/pending-navigation";

import { CellValue, OptionBadge } from "./Cell";
import { reportError } from "../../shared/api/request-feedback";
import { isIncompleteEmail } from "./email";
import { cellEditorKind } from "./cell-editor-kind";
import { CellEditor, type CellNavigation } from "./CellEditor";
import {
  clearCellDraft,
  readCellDraft,
  storeCellDraft,
  type CellDraft,
} from "./cell-draft";
import { copyRecordCells, pasteRecordCells, duplicateRecord } from "./record-actions";
import { dragScroll } from "./drag-scroll";
import { cellRange } from "./cell-range";
import { gridRows } from "./grid-rows";
import { NewGroup } from "./SheetGroup";
import type { RecordTarget } from "./SheetRecordDrawer";
import { SheetRecordMenu } from "./SheetRecordMenu";
import { usePointerReorder } from "./use-pointer-reorder";
import { SolidIcon } from "./FieldIcon";
import { moveGridSelection, type GridPoint as Point } from "./grid-navigation";
import {
  KINDS,
  MAX_BATCH,
  parseCell,
  type Field,
  type Patch,
  type Row,
  type Value,
  type View,
} from "./model";
import { anchorAt, type Anchor } from "./Popover";

const ROW_HEADER_WIDTH = 80;
const COLUMN_ACTION_WIDTH = 44;
const MIN_COLUMN_WIDTH = 100;
const MAX_COLUMN_WIDTH = 600;

function RowSelection({ label, number, checked, indeterminate, onCheckedChange }: {
  label: string;
  number?: number;
  checked: boolean;
  indeterminate?: boolean;
  onCheckedChange: (checked: boolean) => void;
}) {
  const id = useId();
  return <label className="sheet-row-select" htmlFor={id}>
    <Checkbox id={id} nativeButton render={<button type="button" />}
      aria-label={label} checked={checked} indeterminate={indeterminate} onCheckedChange={onCheckedChange}
      className="size-3.5 after:inset-0 data-unchecked:border-muted-foreground" />
    {number !== undefined && <span className="sheet-row-index" aria-hidden="true">{number}</span>}
  </label>;
}

export function SheetGrid({
  rows: loadedRows,
  groupCounts,
  searching = false,
  confirmedRows,
  draftKey,
  discardVersion,
  rowOffset,
  total,
  fields: allFields,
  duplicates = {},
  view,
  readOnly,
  busy,
  hasPending,
  auth,
  onChange,
  onFieldMenu,
  onNewField,
  onWidth,
  onCreateOption,
  onInspect,
  onDraftChange,
  onAdd,
  hasMore,
  loading,
  onMore,
  onPrevious,
  loadRecord,
  onError,
  onPasteError = onError,
  manualOrder = true,
}: {
  manualOrder?: boolean;
  rows: Row[];
  groupCounts?: { value: string; count: number }[];
  searching?: boolean;
  confirmedRows: Row[];
  draftKey: string;
  discardVersion: number;
  rowOffset: number;
  total?: number;
  fields: Field[];
  duplicates?: Record<string, string[]>;
  view: View;
  readOnly: boolean;
  busy: boolean;
  hasPending: boolean;
  auth: AuthRequestOptions;
  onChange: (patches: Patch[]) => Promise<void>;
  onFieldMenu: (f: Field, anchor: Anchor) => void;
  onNewField: (anchor: Anchor) => void;
  onWidth: (id: string, width: number) => void | Promise<unknown>;
  onCreateOption: (field: Field, label: string) => Promise<string>;
  onInspect: (target: RecordTarget) => void;
  onDraftChange: (dirty: boolean) => void;
  onAdd: () => void;
  hasMore: boolean;
  loading: boolean;
  onMore: () => Promise<unknown>;
  onPrevious?: () => Promise<unknown>;
  loadRecord?: (row: Row) => Promise<Row>;
  onError: (error: unknown) => void;
  onPasteError?: (error: unknown) => void;
}) {
  const gridId = useId();
  const actionWidth = readOnly ? 0 : COLUMN_ACTION_WIDTH;
  const [rowHeaderWidth, setRowHeaderWidth] = useState(ROW_HEADER_WIDTH);
  useEffect(() => {
    const media = window.matchMedia("(pointer: coarse)");
    const update = () => setRowHeaderWidth(media.matches ? 144 : ROW_HEADER_WIDTH);
    update(); media.addEventListener?.("change", update);
    return () => media.removeEventListener?.("change", update);
  }, []);
  const scroller = useRef<HTMLDivElement>(null),
    dragging = useRef<number | null>(null);
  const fields = useMemo(
    () =>
      view.field_ids
        .map((id) => allFields.find((f) => f.id === id)!)
        .filter(Boolean),
    [allFields, view.field_ids],
  );
  const groupField = allFields.find(field => field.id === view.group_field_id);
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  const groupId = useRef(view.group_field_id);
  useEffect(() => {
    if (groupId.current === view.group_field_id) return;
    groupId.current = view.group_field_id;
    setCollapsed(new Set());
  }, [view.group_field_id]);
  const layout = useMemo(() => gridRows({
    source: loadedRows, groupField, counts: groupCounts, collapsed, rowHeight: view.row_height,
    rowOffset, editable: !readOnly,
    includeEmpty: !searching && !view.filters.length && !hasMore && !rowOffset && !loading && total === loadedRows.length,
  }), [loadedRows, groupField, groupCounts, collapsed, view.row_height, view.filters.length, rowOffset, readOnly, searching, hasMore, loading, total]);
  const { rows, items, slots } = layout;
  const [start, setStart] = useState<Point | null>(null),
    [end, setEnd] = useState<Point | null>(null),
    [additional, setAdditional] = useState<Point[]>([]),
    [editing, setEditing] = useState<{
      owner: symbol;
      row: Row;
      field: Field;
      value: Value;
      initial?: string;
    } | null>(null),
    [selected, setSelected] = useState<Set<string>>(new Set());
  const [contextMenu, setContextMenu] = useState<{ anchor: Anchor; rowID: string; col?: number } | null>(null);
  const rowReorder = usePointerReorder((id, target, after) => {
    if (readOnly || busy || hasPending || !manualOrder) return;
    void commit().then(ok => {
      if (!ok) return;
      const row = latest.current.rows.find(row => row.id === id);
      if (row) void onChange([{ id, version: row.version, ...(after ? { after_id: target } : { before_id: target }) }]).catch(onError);
    });
  });
  const cellDraftKey = `${draftKey}:cell`;
  const restored = useRef(false);
  const [orphanDraft, setOrphanDraft] = useState<CellDraft | null>(null);
  const queuedCommit = useRef<{
    owner: symbol;
    value?: Value;
    navigation?: CellNavigation;
  } | null>(null);
  function persist(row: Row, fieldId: string, value: Value) {
    try {
      storeCellDraft(cellDraftKey, row, fieldId, value);
    } catch {
      onError("浏览器无法保留单元格草稿，请保持此页面打开并重试保存。");
    }
  }
  useEffect(() => {
    onDraftChange(
      Boolean(
        editing &&
          JSON.stringify(editing.value) !==
            JSON.stringify(editing.row.values[editing.field.id] ?? null),
      ),
    );
  }, [editing, onDraftChange]);
  useEffect(() => () => onDraftChange(false), [onDraftChange]);
  useEffect(() => {
    // A confirmed retry may finish while the user continues typing in the cell.
    // Advance only the acknowledged base version and preserve the newer draft.
    setEditing((current) => {
      if (!current) return current;
      const acknowledged = confirmedRows.find(
        (row) => row.id === current.row.id,
      );
      return acknowledged && acknowledged.version > current.row.version
        ? { ...current, row: acknowledged }
        : current;
    });
  }, [confirmedRows]);
  const [widths, setWidths] = useState(view.widths);
  const firstColumnEnd = rowHeaderWidth + (widths[fields[0]?.id] ?? 180);
  const resizeCleanup = useRef<(() => void) | null>(null);
  useEffect(() => {
    setWidths(view.widths);
    return () => resizeCleanup.current?.();
  }, [view.widths]);
  function columnWidth(size: number) {
    return Math.round(Math.max(MIN_COLUMN_WIDTH, Math.min(MAX_COLUMN_WIDTH, size)));
  }
  async function saveWidth(id: string, size: number) {
    const width = columnWidth(size);
    if (width === (view.widths[id] ?? 180)) return;
    try {
      await onWidth(id, width);
    } catch (error) {
      setWidths(view.widths);
      onError(error);
    }
  }
  function resizeColumn(e: React.PointerEvent<HTMLDivElement>, id: string, initial: number) {
    if (readOnly || busy || e.button !== 0) return;
    e.preventDefault();
    resizeCleanup.current?.();
    const target = e.currentTarget, pointer = e.pointerId, origin = e.clientX;
    const widthAt = (event: PointerEvent) => columnWidth(initial + event.clientX - origin);
    function move(event: PointerEvent) {
      if (event.pointerId !== pointer) return;
      setWidths(old => ({ ...old, [id]: widthAt(event) }));
    }
    function cleanup() {
      target.removeEventListener("pointermove", move);
      target.removeEventListener("pointerup", finish);
      target.removeEventListener("pointercancel", cancel);
      target.removeEventListener("lostpointercapture", cancel);
      window.removeEventListener("blur", cancel);
      resizeCleanup.current = null;
    }
    function cancel() {
      cleanup();
      setWidths(view.widths);
    }
    function finish(event: PointerEvent) {
      if (event.pointerId !== pointer) return;
      cleanup();
      const width = widthAt(event);
      setWidths(old => ({ ...old, [id]: width }));
      void saveWidth(id, width);
    }
    target.setPointerCapture(pointer);
    resizeCleanup.current = cancel;
    target.addEventListener("pointermove", move);
    target.addEventListener("pointerup", finish);
    target.addEventListener("pointercancel", cancel);
    target.addEventListener("lostpointercapture", cancel);
    window.addEventListener("blur", cancel);
  }
  useEffect(() => {
    const node = scroller.current;
    if (!node) return;
    const scroll = dragScroll(node, (x, y) => {
      if (dragging.current === null) return;
      const cell = document.elementFromPoint(x, y)?.closest<HTMLElement>("[data-cell-row]");
      if (!cell || !node.contains(cell)) return;
      const row = Number(cell.dataset.cellRow), col = Number(cell.getAttribute("aria-colindex")) - 2;
      setEnd(old => old?.row === row && old.col === col ? old : { row, col });
    }, { top: 36, left: rowHeaderWidth, right: actionWidth });
    const move = (event: PointerEvent) => {
      if (event.pointerId === dragging.current && event.buttons === 1 && event.pointerType !== "touch")
        scroll.move(event.clientX, event.clientY);
    };
    const stop = () => { dragging.current = null; scroll.cancel(); };
    window.addEventListener("pointermove", move, true);
    window.addEventListener("pointerup", stop, true);
    window.addEventListener("pointercancel", stop, true);
    window.addEventListener("blur", stop);
    return () => {
      stop();
      window.removeEventListener("pointermove", move, true);
      window.removeEventListener("pointerup", stop, true);
      window.removeEventListener("pointercancel", stop, true);
      window.removeEventListener("blur", stop);
    };
  }, [rowHeaderWidth, actionWidth]);
  useEffect(() => {
    if (restored.current || readOnly || !fields.length) return;
    const saved = readCellDraft(cellDraftKey);
    if (!saved) {
      restored.current = true;
      return;
    }
    const index = rows.findIndex((row) => row.id === saved.row.id);
    const col = fields.findIndex((field) => field.id === saved.fieldId);
    if (index < 0 || col < 0) {
      setOrphanDraft((current) =>
        current?.row.id === saved.row.id &&
        current.fieldId === saved.fieldId &&
        JSON.stringify(current.value) === JSON.stringify(saved.value)
          ? current
          : saved,
      );
      return;
    }
    restored.current = true;
    setOrphanDraft(null);
    if (
      JSON.stringify(rows[index].values[saved.fieldId] ?? null) ===
      JSON.stringify(saved.value)
    ) {
      clearCellDraft(cellDraftKey, saved.row.id, saved.fieldId, saved.value);
      return;
    }
    setEditing({ owner: Symbol(), row: saved.row, field: fields[col], value: saved.value });
    setStart({ row: index, col });
    setEnd({ row: index, col });
  }, [rows, fields, readOnly, cellDraftKey]);
  const previousOrder = useRef({
    rows: rows.map((r) => r.id),
    fields: fields.map((f) => f.id),
  });
  useLayoutEffect(() => {
    const previous = previousOrder.current;
    // Preserve selection through prepends and eviction by record identity.
    // A partial range is cleared instead of selecting unrelated cells.
    if (previous.rows.some((id, i) => rows[i]?.id !== id) ||
        previous.fields.some((id, i) => fields[i]?.id !== id)) {
      const positions = new Map(rows.map((row, i) => [row.id, i]));
      const remap = (point: Point | null) => {
        if (!point) return null;
        const row = positions.get(previous.rows[point.row]);
        const col = fields.findIndex(field => field.id === previous.fields[point.col]);
        return row === undefined || col < 0 ? null : { row, col };
      };
      const from = remap(start), to = remap(end);
      setStart(from && to ? from : null);
      setEnd(from && to ? to : null);
      setAdditional(old => from && to ? old.map(remap).filter((p): p is Point => !!p) : []);
      setSelected(old => new Set([...old].filter(id => positions.has(id))));
      dragging.current = null;
    }
    previousOrder.current = {
      rows: rows.map((r) => r.id),
      fields: fields.map((f) => f.id),
    };
  }, [rows, fields]);
  const rowKey = useCallback((index: number) => items[index].key, [items]);
  const virtualRows = useVirtualizer({
    count: items.length,
    getScrollElement: () => scroller.current,
    estimateSize: index => items[index]?.height ?? view.row_height,
    getItemKey: rowKey,
    scrollPaddingStart: 36,
    overscan: 8,
  });
  const columns = useVirtualizer({
    horizontal: true,
    count: fields.length,
    getScrollElement: () => scroller.current,
    estimateSize: (i) => widths[fields[i].id] ?? 180,
    paddingStart: rowHeaderWidth,
    paddingEnd: actionWidth,
    scrollPaddingStart: rowHeaderWidth,
    scrollPaddingEnd: actionWidth,
    overscan: 2,
  });
  useViewScroll(scroller);
  const lastColumns = useRef({ widths, rowHeaderWidth });
  useEffect(() => {
    if (lastColumns.current.widths === widths && lastColumns.current.rowHeaderWidth === rowHeaderWidth) return;
    lastColumns.current = { widths, rowHeaderWidth };
    columns.measure();
  }, [widths, rowHeaderWidth]);
  useEffect(() => {
    virtualRows.measure();
  }, [items]);
  const width =
    rowHeaderWidth +
    fields.reduce((s, f) => s + (widths[f.id] ?? 180), 0) +
    actionWidth;
  const hasTailAction = hasMore || !readOnly;
  const ariaRows = groupField ? (hasMore || rowOffset ? -1 : items.length + 1 + Number(hasTailAction)) : (total ?? rowOffset + rows.length) + 1 + Number(hasTailAction);
  const columnCount = fields.length + (readOnly ? 1 : 2);
  const pagingAnchor = useRef<{
    id: string;
    offset: number;
    first: string;
    last: string;
    count: number;
  } | null>(null);
  const fetchingWindow = useRef(false);
  const previousTop = useRef(0);
  function captureAnchor() {
    const top = scroller.current?.scrollTop ?? 0;
    // The DOM can jump farther than the overscan region before the next
    // virtualizer render. Look up the actual offset in the full measurements.
    const first = virtualRows.getVirtualItemForOffset(top);
    if (first && items[first.index] && loadedRows.length)
      pagingAnchor.current = {
        id: items[first.index].key,
        offset: top - first.start,
        first: loadedRows[0].id,
        last: loadedRows.at(-1)!.id,
        count: loadedRows.length,
      };
  }
  async function more(backward = false) {
    const fetch = backward ? onPrevious : hasMore ? onMore : undefined;
    if (!fetch || loading || fetchingWindow.current) return;
    fetchingWindow.current = true;
    captureAnchor();
    try {
      await fetch();
    } catch (e) {
      pagingAnchor.current = null;
      onError(e);
    } finally {
      fetchingWindow.current = false;
    }
  }
  function onScroll() {
    const node = scroller.current;
    if (!node || !node.clientHeight) return;
    const top = node.scrollTop, delta = top - previousTop.current;
    previousTop.current = top;
    if (fetchingWindow.current) {
      // Continue following the reader while a slow page is in flight.
      captureAnchor();
      return;
    }
    const margin = Math.max(node.clientHeight, view.row_height * 12);
    if (delta < 0 && top < margin && onPrevious) void more(true);
    if (delta > 0 && node.scrollHeight - top - node.clientHeight < margin && hasMore) void more();
  }
  useLayoutEffect(() => {
    const anchor = pagingAnchor.current;
    if (
      !anchor ||
      !loadedRows.length ||
      (loadedRows.length === anchor.count &&
        loadedRows[0].id === anchor.first &&
        loadedRows.at(-1)!.id === anchor.last)
    )
      return;
    const index = items.findIndex(item => item.key === anchor.id);
    if (index >= 0 && loadedRows[0].id !== anchor.first) {
      let top = 0;
      for (let i = 0; i < index; i++)
        top += items[i].height;
      previousTop.current = Math.max(0, top + anchor.offset);
      virtualRows.scrollToOffset(previousTop.current);
    }
    pagingAnchor.current = null;
  }, [items, loadedRows]);
  const bounds = useMemo(() => cellRange(start, end, additional), [start, end, additional]);
  function selectRecords(next: Set<string>) {
    dragging.current = null;
    setStart(null);
    setEnd(null);
    setAdditional([]);
    setSelected(next);
  }
  function select(p: Point, shift: boolean, additive = false) {
    setSelected(new Set());
    scroller.current?.focus({ preventScroll: true });
    if (additive && bounds && !shift) {
      const points = bounds.points();
      if (bounds.has(p.row, p.col)) {
        const remaining = points.filter(cell => cell.row !== p.row || cell.col !== p.col);
        const anchor = remaining.pop() ?? null;
        setStart(anchor);
        setEnd(anchor);
        setAdditional(remaining);
        dragging.current = null;
        return;
      }
      setAdditional(points);
    } else if (!shift) setAdditional([]);
    if (!shift || !start) setStart(p);
    setEnd(p);
  }
  function edit(p: Point, initial?: string) {
    if (orphanDraft) {
      onError("请先保存、导出或放弃上次的单元格草稿。");
      return;
    }
    const row = rows[p.row], field = fields[p.col];
    if (!row || !field || readOnly || busy || KINDS[field.kind].system) return;
    if (!end || end.row !== p.row || end.col !== p.col || selected.size) select(p, false);
    const existing = readCellDraft(cellDraftKey);
    if (
      existing &&
      (existing.row.id !== row.id || existing.fieldId !== field.id)
    ) {
      setOrphanDraft(existing);
      return;
    }
    // A partially visible cell may sit behind either sticky gutter.
    virtualRows.scrollToIndex(slots[p.row], { align: "auto" });
    columns.scrollToIndex(p.col, { align: "auto" });
    const control = cellEditorKind(field.kind);
    if (control === "checkbox") {
      if (initial === undefined)
        void onChange([{ id: row.id, version: row.version, values: { [field.id]: !row.values[field.id] } }]).catch(onError);
      return;
    }
    const value = existing
      ? existing.value
      : initial !== undefined && (control === "text" || control === "number")
        ? initial
        : (row.values[field.id] ?? null);
    const base = existing?.row ?? row;
    if (JSON.stringify(value) !== JSON.stringify(base.values[field.id] ?? null))
      persist(base, field.id, value);
    setEditing({ owner: Symbol(), row: base, field, value, initial });
  }
  const latest = useRef({ rows, slots, fields, onChange, editing, confirmedRows });
  latest.current = { rows, slots, fields, onChange, editing, confirmedRows };
  useEffect(() => {
    if (!discardVersion) return;
    latest.current.editing = null;
    queuedCommit.current = null;
    setEditing(null);
    setOrphanDraft(null);
  }, [discardVersion]);
  const saving = useRef<Promise<boolean> | null>(null);
  function leaveGrid(backward: boolean) {
    const grid = scroller.current;
    if (!grid) return;
    const items = Array.from(
      document.querySelectorAll<HTMLElement>(
        "a[href],button,input,select,textarea,[tabindex]",
      ),
    ).filter(
      (el) =>
        el.tabIndex >= 0 &&
        !el.matches(":disabled") &&
        !el.closest("[inert]") &&
        el.getClientRects().length > 0 &&
        !grid.contains(el),
    );
    const direction = backward
      ? Node.DOCUMENT_POSITION_PRECEDING
      : Node.DOCUMENT_POSITION_FOLLOWING;
    const target = (backward ? items.reverse() : items).find((el) =>
      Boolean(grid.compareDocumentPosition(el) & direction),
    );
    target?.focus();
  }
  function commit(
    value?: Value,
    navigation?: CellNavigation,
    owner?: symbol,
  ): Promise<boolean> {
    const draft = latest.current.editing;
    // Portal and async option callbacks can outlive the cell that opened
    // them, even if the user has since reopened that exact same cell.
    if (owner && draft?.owner !== owner) return Promise.resolve(false);
    if (saving.current) return saving.current;
    if (!draft) return Promise.resolve(!hasPending);
    if (hasPending || busy) {
      if (navigation) queuedCommit.current = { owner: draft.owner, value, navigation };
      return Promise.resolve(false);
    }
    const acknowledged = latest.current.confirmedRows.find(
      (row) => row.id === draft.row.id && row.version > draft.row.version,
    );
    const active = acknowledged ? { ...draft, row: acknowledged } : draft;
    const task = Promise.resolve().then(async () => {
      try {
        if (latest.current.editing?.owner !== active.owner) return false;
        let nextValue = value === undefined ? active.value : value;
        if (active.field.kind === "email" && typeof nextValue === "string" && isIncompleteEmail(nextValue)) {
          reportError("请填写完整的邮箱地址");
          return false;
        }
        if (typeof nextValue === "string" && KINDS[active.field.kind].numeric)
          nextValue = parseCell(active.field, nextValue);
        let projected = active.row;
        if (
          JSON.stringify(nextValue) !==
          JSON.stringify(active.row.values[active.field.id] ?? null)
        ) {
          const values = { [active.field.id]: nextValue };
          await latest.current.onChange([{ id: active.row.id, version: active.row.version, values }]);
          // Admission means the journal is durable, not that the server replied.
          // Tab may open the next cell before React renders the pending overlay.
          projected = { ...active.row, version: active.row.version + 1, values: { ...active.row.values, ...values } };
        }
        const newerDraft = latest.current.editing;
        if (newerDraft?.owner !== active.owner) return false;
        if (JSON.stringify(newerDraft.value) !== JSON.stringify(active.value)) {
          setEditing({ ...newerDraft, row: projected });
          return false;
        }
        latest.current.editing = null;
        clearCellDraft(
          cellDraftKey,
          active.row.id,
          active.field.id,
          active.value,
        );
        setEditing(null);
        if (navigation || value !== undefined)
          scroller.current?.focus({ preventScroll: true });
        if (navigation) {
          const row = latest.current.rows.findIndex(
              (r) => r.id === active.row.id,
            ),
            col = latest.current.fields.findIndex(
              (f) => f.id === active.field.id,
            );
          if (row >= 0 && col >= 0) {
            const next = moveGridSelection(
              { row, col },
              navigation === "next" || navigation === "previous"
                ? "Tab"
                : "Enter",
              navigation === "previous" || navigation === "up",
              latest.current.rows.length,
              latest.current.fields.length,
            );
            if (!next && (navigation === "next" || navigation === "previous"))
              leaveGrid(navigation === "previous");
            if (next && (next.row !== row || next.col !== col)) {
              select(next, false);
              virtualRows.scrollToIndex(latest.current.slots[next.row], { align: "auto" });
              columns.scrollToIndex(next.col, { align: "auto" });
              const target = latest.current.rows[next.row],
                field = latest.current.fields[next.col];
              const record = projected.id === target.id ? projected : target;
              if (!KINDS[field.kind].system && field.kind !== "checkbox")
                setEditing({
                  owner: Symbol(),
                  row: record,
                  field,
                  value: record.values[field.id] ?? null,
                });
            }
          }
        }
        return true;
      } catch (e) {
        onError(e);
        return false;
      } finally {
        saving.current = null;
      }
    });
    saving.current = task;
    return task;
  }
  async function toggleGroup(id: string) {
    if (editing && !(await commit())) return;
    setCollapsed(current => {
      const next = new Set(current);
      if (current.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }
  const flush = useRef(commit);
  flush.current = commit;
  useEffect(() => {
    if (hasPending || busy || !queuedCommit.current) return;
    const queued = queuedCommit.current;
    queuedCommit.current = null;
    void flush.current(queued.value, queued.navigation, queued.owner);
  }, [hasPending, busy, confirmedRows]);
  useEffect(
    () =>
      registerPendingNavigation(async () => {
        if (!(await flush.current()))
          throw new Error("数据表修改尚未保存，请重试后再离开");
      }),
    [],
  );
  function currentRow(id: string) {
    const row = latest.current.rows.find(value => value.id === id);
    const confirmed = latest.current.confirmedRows.find(value => value.id === id);
    return confirmed && row && confirmed.version > row.version ? confirmed : row;
  }
  async function openRecordMenu(rowID: string, anchor: Anchor, col?: number) {
    if (editing && !(await commit())) return;
    const index = latest.current.rows.findIndex(row => row.id === rowID);
    if (index < 0) return;
    if (!selected.has(rowID)) {
      setSelected(new Set());
      const inRange = col !== undefined && bounds?.has(index, col);
      if (!inRange) select({ row: index, col: col ?? 0 }, false);
    }
    setContextMenu({ anchor, rowID, col });
  }
  function copyText() {
    if (selected.size) return copyRecordCells(rows.filter(row => selected.has(row.id)), fields);
    if (contextMenu?.col === undefined && contextMenu) {
      const row = currentRow(contextMenu.rowID); return row ? copyRecordCells([row], fields) : "";
    }
    return bounds ? copyRecordCells(rows, fields, bounds) : "";
  }
  function pasteText(text: string) {
    if (readOnly || busy || hasPending || (!bounds && !selected.size)) return;
    try {
      const targets = selected.size ? rows.filter(row => selected.has(row.id)) : rows;
      const patches = pasteRecordCells(text, targets, fields, selected.size ? undefined : bounds ?? undefined);
      if (hasMore && patches.some(patch => !patch.version))
        throw new Error("粘贴范围超出已加载记录，请先向下滚动加载");
      if (selected.size && patches.length > selected.size) throw new Error("粘贴行数超出已勾选的记录范围");
      if (editing) {
        clearCellDraft(cellDraftKey, editing.row.id, editing.field.id, editing.value);
        queuedCommit.current = null; latest.current.editing = null; setEditing(null);
      }
      void onChange(patches).catch(onError);
    } catch (error) { onPasteError(error); }
  }
  function menuDelete() {
    if (!contextMenu) return;
    const targets = selected.has(contextMenu.rowID) ? rows.filter(row => selected.has(row.id)) : [currentRow(contextMenu.rowID)].filter((row): row is Row => Boolean(row));
    if (targets.length > MAX_BATCH) { onError(`每次最多删除 ${MAX_BATCH} 条记录`); return; }
    void onChange(targets.map(row => ({ id: row.id, version: row.version, delete: true }))).then(() => setSelected(new Set())).catch(onError);
  }
  function keyboard(e: KeyboardEvent) {
    // A header separator, popover or form control owns its own keys.
    // In particular Delete there must never clear an old grid selection.
    if (e.defaultPrevented || e.target !== e.currentTarget || editing || e.nativeEvent.isComposing) return;
    if (e.key === "Escape") {
      selectRecords(new Set());
      return;
    }
    if (e.key === "Tab" && !end) return;
    if ((e.ctrlKey || e.metaKey) && e.key === "a") {
      e.preventDefault();
      setSelected(new Set());
      setAdditional([]);
      if (rows.length && fields.length) {
        setStart({ row: 0, col: 0 });
        setEnd({ row: rows.length - 1, col: fields.length - 1 });
      }
      return;
    }
    const p = end ?? { row: 0, col: 0 };
    if (
      [
        "ArrowUp",
        "ArrowDown",
        "ArrowLeft",
        "ArrowRight",
        "Tab",
        "Enter",
      ].includes(e.key)
    ) {
      const next = moveGridSelection(
        p,
        e.key,
        e.shiftKey,
        rows.length,
        fields.length,
      );
      if (!next) {
        if (e.key === "Tab") {
          e.preventDefault();
          leaveGrid(e.shiftKey);
        }
        return;
      }
      e.preventDefault();
      select(next, e.shiftKey && e.key !== "Tab");
      virtualRows.scrollToIndex(latest.current.slots[next.row], { align: "auto" });
      columns.scrollToIndex(next.col, { align: "auto" });
    } else if (e.key === "ContextMenu" || (e.shiftKey && e.key === "F10")) {
      e.preventDefault(); const row = rows[p.row]; if (row) void openRecordMenu(row.id, anchorAt(scroller.current?.querySelector(".sheet-cell.active") ?? scroller.current!), p.col);
    } else if (e.key === " ") {
      e.preventDefault(); if (rows[p.row]) onInspect({ row: rows[p.row], trigger: scroller.current });
    } else if (e.key === "F2") {
      e.preventDefault(); edit(p);
    } else if (
      (e.key === "Delete" || e.key === "Backspace") &&
      bounds &&
      !readOnly
    ) {
      e.preventDefault();
      const patches: Patch[] = [];
      for (let i = bounds.top; i <= bounds.bottom; i++) {
        const values: Record<string, Value> = {};
        for (let j = bounds.left; j <= bounds.right; j++)
          if (bounds.has(i, j) && !KINDS[fields[j].kind].system) values[fields[j].id] = null;
        if (Object.keys(values).length) patches.push({ id: rows[i].id, version: rows[i].version, values });
      }
      if (patches.length > MAX_BATCH)
        onError("每次最多修改 200 条记录，请缩小选区");
      else if (patches.length) void onChange(patches).catch(onError);
    } else if (e.key.length === 1 && !e.metaKey && !e.ctrlKey && !e.altKey) {
      e.preventDefault();
      edit(p, e.key);
    }
  }
  const renderedRows = virtualRows.getVirtualItems();
  const renderedColumns = columns.getVirtualItems();
  const activeCellId = !selected.size && end &&
    renderedRows.some(item => item.index === slots[end.row]) &&
    renderedColumns.some(col => col.index === end.col)
    ? `${gridId}-${rows[end.row].id}-${fields[end.col].id}`
    : undefined;
  return (
    <div
      className="sheet-grid-area"
      style={
        {
          "--sheet-row-header-width": `${rowHeaderWidth}px`,
          "--sheet-first-end": `${firstColumnEnd}px`,
          "--sheet-column-action-width": `${actionWidth}px`,
        } as CSSProperties
      }
    >
      {orphanDraft && (
        <DraftActions label="单元格草稿"><Button
            size="sm"
            onClick={() => {
              const url = URL.createObjectURL(
                new Blob([JSON.stringify(orphanDraft, null, 2)], {
                  type: "application/json",
                }),
              );
              const link = document.createElement("a");
              link.href = url;
              link.download = "data-table-cell-draft.json";
              link.click();
              setTimeout(() => URL.revokeObjectURL(url), 0);
            }}
          >
            导出草稿
          </Button>
<ConfirmAction title="放弃单元格草稿" description="这份尚未保存的单元格内容将被清除。需要保留时，请先导出草稿。" confirmLabel="确认放弃" onConfirm={() => {
              clearCellDraft(
                cellDraftKey,
                orphanDraft.row.id,
                orphanDraft.fieldId,
                orphanDraft.value,
              );
              setOrphanDraft(null);
              restored.current = true;
            }}>
            <Button size="sm">放弃草稿</Button>
          </ConfirmAction></DraftActions>
      )}
      <div
        className="sheet-grid-scroll"
        ref={scroller}
        role="grid"
        aria-label="数据表"
        aria-readonly={readOnly}
        aria-multiselectable="true"
        aria-activedescendant={activeCellId}
        aria-busy={loading || undefined}
        aria-rowcount={ariaRows}
        aria-colcount={columnCount}
        tabIndex={0}
        onScroll={onScroll}
        onKeyDown={keyboard}
        onPointerDown={event => {
          if (event.target === event.currentTarget && event.button === 0 && !editing) selectRecords(new Set());
        }}
        onCopy={(event) => {
          if (editing) return;
          if (event.target !== event.currentTarget &&
              !(selected.size && (event.target as HTMLElement).closest(".sheet-row-select"))) return;
          if (!bounds && !selected.size) return;
          const text = copyText();
          event.preventDefault(); event.clipboardData.setData("text/plain", text);
        }}
        onPaste={(event) => {
          if (!Array.from(event.clipboardData.types ?? ["text/plain"]).includes("text/plain")) return;
          const target = event.target as HTMLElement;
          if (target !== event.currentTarget && !target.closest(".sheet-inline-input") &&
              !(selected.size && target.closest(".sheet-row-select"))) return;
          const text = event.clipboardData.getData("text/plain");
          if ((editing && !/[\t\r\n]/.test(text)) || readOnly || busy || hasPending) return;
          event.preventDefault(); pasteText(text);
        }}
      >
        <div className="sheet-grid-header" role="row" aria-rowindex={1} style={{ width }}>
          <div className="sheet-row-label" role="columnheader" aria-colindex={1} aria-label="记录选择">
            <RowSelection label="选择当前已加载记录" checked={rows.length > 0 && selected.size === rows.length}
              indeterminate={selected.size > 0 && selected.size < rows.length}
              onCheckedChange={checked => selectRecords(checked ? new Set(rows.map(row => row.id)) : new Set())} />
          </div>
          {renderedColumns.map((col) => {
            const field = fields[col.index];
            return (
              <div
                key={field.id}
                role="columnheader"
                aria-colindex={col.index + 2}
                className="sheet-grid-heading"
                onContextMenu={event => { if (readOnly) return; event.preventDefault(); onFieldMenu(field, { left: event.clientX, top: event.clientY }); }}
                style={{ left: col.start, width: col.size }}
              >
                <Button
                  size="sm"
                  disabled={readOnly}
                  aria-label={`${field.name}列菜单`}
                  onClick={(e) => onFieldMenu(field, anchorAt(e.currentTarget))} variant="ghost"
                >
                  <SolidIcon kind={field.kind} />
                  <span>{field.name}</span>
                  <ChevronDown size={12} />
                </Button>
                <div
                  role="separator"
                  aria-label={`调整${field.name}列宽`}
                  aria-orientation="vertical"
                  aria-valuenow={col.size}
                  aria-valuemin={MIN_COLUMN_WIDTH}
                  aria-valuemax={MAX_COLUMN_WIDTH}
                  aria-valuetext={`${Math.round(col.size)} 像素`}
                  tabIndex={readOnly ? -1 : 0}
                  aria-disabled={readOnly || undefined}
                  className="sheet-resize"
                  onKeyDown={(e) => {
                    if (readOnly || busy) return;
                    if (["ArrowLeft", "ArrowRight"].includes(e.key)) {
                      e.preventDefault();
                      void saveWidth(field.id, col.size + (e.key === "ArrowLeft" ? -10 : 10));
                    }
                  }}
                  onPointerDown={e => resizeColumn(e, field.id, col.size)}
                />
              </div>
            );
          })}
          {!readOnly && (
            <div role="columnheader" aria-colindex={columnCount} aria-label="字段操作" className="sheet-column-actions">
              <Button
                size="sm"
                className="sheet-add-column"
                title="添加字段"
                aria-label="添加字段"
                onClick={(event) => onNewField(anchorAt(event.currentTarget))} variant="ghost"
              >
                <Plus size={15} />
              </Button>
            </div>
          )}
        </div>
        {loading && !loadedRows.length ? <div className="px-4"><LoadingState label="正在读取记录…" compact /></div> : null}
        <div
          className="sheet-grid-body"
          role={items.length ? "rowgroup" : undefined}
          data-reorder-scope="records"
          style={{ height: virtualRows.getTotalSize(), width }}
        >
          {renderedRows.map((virtual) => {
            const item = items[virtual.index];
            const ariaIndex = rowOffset + virtual.index + 2;
            if (item.kind !== "record") {
              const { group } = item;
              const closed = collapsed.has(group.id);
              return (
                <div key={item.key} role="row" aria-rowindex={ariaIndex}
                  className={item.kind === "heading" ? "sheet-group-heading" : "sheet-group-add"}
                  style={{ top: virtual.start, height: virtual.size }}>
                  <div role="gridcell" aria-colspan={columnCount} className="sheet-group-controls">
                    {item.kind === "heading" ? (
                      <Button size="sm" variant="ghost" aria-expanded={!closed} aria-label={`${closed ? "展开" : "收起"}分组 ${group.label}，${group.count} 条记录`}
                        className="h-full w-full justify-start gap-0 rounded-none px-0 font-normal aria-expanded:bg-transparent aria-expanded:hover:bg-accent dark:aria-expanded:bg-transparent dark:aria-expanded:hover:bg-accent"
                        onClick={() => void toggleGroup(group.id)}>
                        <span className="grid w-(--sheet-row-header-width) shrink-0 place-items-center">
                          <ChevronDown className={closed ? "-rotate-90" : ""} />
                        </span>
                        <OptionBadge {...group} />
                        <span className="ms-auto shrink-0 px-2 text-xs text-muted-foreground">{group.count} 条记录</span>
                      </Button>
                    ) : (
                      <Button size="sm" variant="ghost" className="h-full w-full justify-start rounded-none px-0 text-muted-foreground"
                        aria-label={`在${group.label}添加记录`} title={`在${group.label}添加记录`} disabled={busy}
                        onClick={() => void onChange([{ id: newUUID(), version: 0, values: { [view.group_field_id]: group.id || null } }]).catch(onError)}>
                        <span className="grid w-(--sheet-row-header-width) place-items-center"><Plus className="size-4" /></span>
                      </Button>
                    )}
                  </div>
                </div>
              );
            }
            const row = rows[item.index];
            const recordNumber = rowOffset + item.sourceIndex + 1;
            return (
              <div
                role="row"
                aria-rowindex={ariaIndex}
                className={`sheet-grid-row${selected.has(row.id) ? " row-selected" : ""}`}
                aria-selected={selected.has(row.id)}
                data-reorder-id={row.id}
                data-drop={rowReorder.target?.id === row.id ? (rowReorder.target.after ? "after" : "before") : undefined}
                onContextMenu={event => { event.preventDefault(); void openRecordMenu(row.id, { left: event.clientX, top: event.clientY }); }}
                key={row.id}
                style={{ top: virtual.start, height: virtual.size, width }}
              >
                <div
                  className="sheet-row-label"
                  role="rowheader"
                  aria-colindex={1}
                >
                  <button type="button" className="sheet-row-drag sheet-drag-handle" aria-label={`拖拽记录 ${recordNumber}`} title={manualOrder ? "拖拽调整记录顺序；上下键可移动" : "请先关闭排序、筛选和分组"} disabled={readOnly || busy || hasPending || !manualOrder || selected.size > 1}
                    onPointerDown={event => rowReorder.start(event, row.id)} onKeyDown={event => {
                      if (!["ArrowUp", "ArrowDown"].includes(event.key)) return;
                      event.preventDefault(); const target = rows[item.index + (event.key === "ArrowUp" ? -1 : 1)];
                      if (target) void onChange([{ id: row.id, version: row.version, ...(event.key === "ArrowUp" ? { before_id: target.id } : { after_id: target.id }) }]).catch(onError);
                    }}><GripVertical size={16} /></button>
                  <RowSelection label={`选择记录 ${recordNumber}`} number={groupField ? item.number : recordNumber}
                    checked={selected.has(row.id)} onCheckedChange={checked => {
                      const next = new Set(selected);
                      if (checked) next.add(row.id);
                      else next.delete(row.id);
                      selectRecords(next);
                    }} />
                  <Button size="sm" className="sheet-row-inspect" aria-label={`查看记录 ${recordNumber}`} aria-haspopup="dialog" onClick={event => onInspect({ row, trigger: event.currentTarget })} variant="ghost"><Expand size={15} /></Button>
                </div>
                {renderedColumns.map((col) => {
                  const field = fields[col.index],
                    isEditing =
                      editing?.row.id === row.id &&
                      editing.field.id === field.id;
                  const inRange = !selected.size && !!bounds?.has(item.index, col.index),
                    multi = inRange && bounds && bounds.count > 1,
                    isActive =
                      !selected.size && end?.row === item.index && end.col === col.index;
                  return (
                    <div
                      role="gridcell"
                      id={isActive ? activeCellId : undefined}
                      aria-colindex={col.index + 2}
                      data-first-column={col.index === 0 || undefined}
                      data-cell-row={item.index}
                      data-range={multi ? [
                        !bounds.has(item.index - 1, col.index) && "top",
                        !bounds.has(item.index + 1, col.index) && "bottom",
                        !bounds.has(item.index, col.index - 1) && "left",
                        !bounds.has(item.index, col.index + 1) && "right",
                      ].filter(Boolean).join(" ") : undefined}
                      aria-selected={inRange || selected.has(row.id)}
                      key={field.id}
                      className={`sheet-cell${duplicates[field.id]?.includes(row.id) ? " duplicate" : ""}${inRange && !isActive ? " selected" : ""}${isActive ? " active" : ""}${isEditing ? " editing" : ""}`}
                      style={{
                        left: col.start,
                        width: col.size,
                        color: view.text_colors[field.id]
                          ? `var(--sheet-ink-${view.text_colors[field.id]})`
                          : undefined,
                      }}
                      onContextMenu={event => { event.preventDefault(); event.stopPropagation(); void openRecordMenu(row.id, { left: event.clientX, top: event.clientY }, col.index); }}
                      onPointerDown={(e) => {
                        if (e.button !== 0) return;
                        if (
                          isEditing ||
                          (e.target as HTMLElement).closest("a,button")
                        )
                          return;
                        const p = { row: item.index, col: col.index };
                        const additive = e.metaKey || e.ctrlKey;
                        if (e.pointerType !== "touch") e.preventDefault();
                        dragging.current = e.pointerType === "touch" ? null : e.pointerId;
                        if (editing) {
                          void commit().then(ok => {
                            if (ok) select(p, e.shiftKey, additive);
                            else dragging.current = null;
                          });
                        } else select(p, e.shiftKey, additive);
                      }}
                      onPointerEnter={event => {
                        if (dragging.current !== null && dragging.current === event.pointerId && event.buttons === 1)
                          setEnd({ row: item.index, col: col.index });
                      }}
                      onDoubleClick={(event) => {
                        if (
                          isEditing ||
                          event.shiftKey || event.ctrlKey || event.metaKey ||
                          readOnly ||
                          busy ||
                          (event.target as HTMLElement).closest("a,button")
                        )
                          return;
                        if (editing) return;
                        select({ row: item.index, col: col.index }, false);
                        edit({ row: item.index, col: col.index });
                      }}
                    >
                      {isEditing ? (
                        <CellEditor
                          key={`${row.id}:${field.id}`}
                          field={field}
                          value={editing.value}
                          initial={editing.initial}
                          auth={auth}
                          onChange={(value) => {
                            const current = latest.current.editing;
                            if (current?.owner !== editing.owner) return;
                            // 选中补全项后可在同一事件里提交，提交与恢复必须读取同一份草稿。
                            const updated = { ...current, value };
                            latest.current.editing = updated;
                            persist(current.row, current.field.id, value);
                            setEditing(updated);
                          }}
                          onCommit={(value, navigation) => commit(value, navigation, editing.owner)}
                          onCancel={() => {
                            const current = latest.current.editing;
                            if (current?.owner !== editing.owner) return;
                            queuedCommit.current = null;
                            clearCellDraft(cellDraftKey, current.row.id, current.field.id, current.value);
                            latest.current.editing = null;
                            setEditing(null);
                            scroller.current?.focus();
                          }}
                          onCreateOption={
                            ["select", "multi_select"].includes(field.kind)
                              ? (label) => onCreateOption(field, label)
                              : undefined
                          }
                        />
                      ) : (
                        <>
                          <CellValue
                            field={field}
                            value={row.values[field.id]}
                            interactive={!readOnly && !busy}
                          />
                          {!readOnly &&
                            [
                              "select",
                              "multi_select",
                              "datetime",
                              "person",
                            ].includes(field.kind) && (
                              <span
                                className="sheet-cell-picker"
                                aria-hidden="true"
                              >
                                <ChevronDown size={14} />
                              </span>
                            )}
                        </>
                      )}
                    </div>
                  );
                })}
              </div>
            );
          })}
        </div>
        <div className="sheet-grid-tail" role={hasTailAction ? "row" : undefined} aria-rowindex={ariaRows > 0 && hasTailAction ? ariaRows : undefined} style={{ width }}>
          <div className="contents" role={hasTailAction ? "gridcell" : undefined} aria-colindex={hasTailAction ? 1 : undefined} aria-colspan={hasTailAction ? columnCount : undefined}>
            {hasMore ? (
              <Button
                size="sm"
                disabled={loading}
                onClick={() => void more()} variant="ghost"
              >
                {loading ? "正在加载…" : "加载更多记录"}
              </Button>
            ) : !readOnly && groupField ? (
              <NewGroup key={groupField.id} field={groupField} disabled={busy} onCreate={onCreateOption} onError={onError} />
            ) : !readOnly ? (
              <Button
                size="sm"
                aria-label="添加记录"
                className="sheet-add-row"
                disabled={busy}
                onClick={onAdd} variant="ghost"
              >
                <Plus size={15} />
              </Button>
            ) : null}
          </div>
        </div>
      </div>
      {contextMenu && <SheetRecordMenu anchor={contextMenu.anchor} multiple={selected.has(contextMenu.rowID) && selected.size > 1} readOnly={readOnly} busy={busy || hasPending} manualOrder={manualOrder}
        onClose={() => setContextMenu(null)}
        onCopy={() => { void navigator.clipboard.writeText(copyText()).catch(onError); }}
        onPaste={() => { void navigator.clipboard.readText().then(pasteText).catch(() => onError("浏览器无法读取剪贴板，请使用 Ctrl+V 或 Command+V 粘贴")); }}
        onInsert={(before, count) => { void onChange(Array.from({ length: count }, () => ({ id: newUUID(), version: 0, values: {}, ...(before ? { before_id: contextMenu.rowID } : { after_id: contextMenu.rowID }) }))).catch(onError); }}
        onDuplicate={() => {
          const row = currentRow(contextMenu.rowID);
          if (row) void (loadRecord?.(row) ?? Promise.resolve(row))
            .then(full => onChange([duplicateRecord(full, allFields, manualOrder)])).catch(onError);
        }}
        onInspect={() => { const row = currentRow(contextMenu.rowID); if (row) onInspect({ row, trigger: scroller.current }); }} onDelete={menuDelete} />}
      <SheetSummary view={view} groupField={groupField} total={total} groups={groupCounts}
        selection={selected.size ? `已选择 ${selected.size} 条记录` : bounds
          ? `已选择 ${bounds.count} 个单元格`
          : undefined} />
    </div>
  );
}
