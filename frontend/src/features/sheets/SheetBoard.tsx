import { Checkbox } from "@orbis/ui/checkbox";
import { Card } from "@orbis/ui/card";
import { Pagination } from "@orbis/ui/pagination";
import "./grid.css";
import { cn } from "@orbis/ui/cn";
import { sheetMutedClassName } from "./sheet-chrome";
import { ApiError } from "../../shared/api/api-client";
import { reportError } from "../../shared/api/request-feedback";
import { useQuery } from "@tanstack/react-query";
import { ActiveViewOnly } from "./SheetViewPanels";
import { useViewScroll } from "./use-view-scroll";
import { useVirtualizer } from "@tanstack/react-virtual";
import { memo, useEffect, useRef, useState, type CSSProperties } from "react";
import { newUUID } from "../../shared/ids";
import { Button } from "@orbis/ui/button";
import { Expand, GripVertical, MoreHorizontal, Pencil, Plus } from "@orbis/ui/icons";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@orbis/ui/dropdown-menu";
import type { RecordTarget } from "./SheetRecordDrawer";
import { FieldIcon } from "./FieldIcon";
import { CellValue, OptionBadge, PersonChip } from "./Cell";
import { isIncompleteEmail } from "./email";
import { cellEditorKind } from "./cell-editor-kind";
import { ProgressControl, RatingControl } from "./CellControls";
import { CellEditor } from "./CellEditor";
import {
  KINDS,
  parseCell,
  type Field,
  type Row,
  type Value,
  type View,
} from "./model";
import { boardGroups, groupValue, moveGroup, type BoardGroup } from "./grouping";
import { usePointerReorder } from "./use-pointer-reorder";
import { queryVersion } from "./sheet-cache";
import { boardColumnQuery, type SheetController } from "./use-sheet";

const INLINE_TEXT_LIMIT = 12;
const CARD_FIELDS = 5;
const RECORD_TRANSFER = "application/orbis-sheet-record";
function dragPayload(sheet: string, row: Row) {
  return JSON.stringify({ sheet, id: row.id, version: row.version });
}

const BoardCell = memo(function BoardCell({
  auth,
  change,
  busy,
  field,
  row,
  readOnly,
  primary,
}: {
  auth: SheetController["auth"];
  change: SheetController["change"];
  busy: boolean;
  field: Field;
  row: Row;
  readOnly: boolean;
  primary: boolean;
}) {
  const [editHeight, setEditHeight] = useState<number | null>(null);
  const [value, setValue] = useState<Value>(null);
  const editing = editHeight !== null;
  const cell = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const wasEditing = useRef(false);
  const saving = useRef(false);
  const editingVersion = useRef(row.version);
  const control = cellEditorKind(field.kind);
  const editable = !readOnly && control !== "readonly";
  const direct = control === "rating" || control === "progress" || control === "checkbox";
  const raw = row.values[field.id] ?? null;
  useEffect(() => {
    if (wasEditing.current && !editing) trigger.current?.focus({ preventScroll: true });
    wasEditing.current = editing;
  }, [editing]);
  function edit() {
    if (!editable || busy || editing || direct) return;
    editingVersion.current = row.version;
    setValue(raw);
    setEditHeight(cell.current?.getBoundingClientRect().height ?? 24);
  }
  async function commit(next: Value = value) {
    if (!editable || busy || saving.current) return false;
    saving.current = true;
    try {
      if (field.kind === "email" && typeof next === "string" && isIncompleteEmail(next)) {
        reportError("请填写完整的邮箱地址");
        return false;
      }
      const result = typeof next === "string" && control === "number" ? parseCell(field, next) : next;
      if (JSON.stringify(result) !== JSON.stringify(raw)) {
        await change([{ id: row.id, version: editing ? editingVersion.current : row.version, values: { [field.id]: result } }]);
      }
      setEditHeight(null);
      return true;
    } catch (error) {
      reportError(error);
      return false;
    } finally {
      saving.current = false;
    }
  }
  const multiline = !primary && field.kind === "text" && typeof raw === "string" && raw.length > INLINE_TEXT_LIMIT;
  return (
    <div
      className={cn("sheet-card-field group/field relative flex min-w-0 items-center gap-1 text-xs leading-5",
        editable && !direct && "rounded hover:bg-accent/70", editable && !direct && (control === "text" || control === "number" ? "cursor-text" : "cursor-pointer"),
        primary && "sheet-card-title me-6 text-sm font-semibold", multiline && "flex-col items-stretch gap-0.5")}
      onClick={(e) => {
        e.stopPropagation();
        if ((e.target as HTMLElement).closest("button,a,input,textarea,select")) return;
        edit();
      }}
    >
      {!primary && <span className={cn("flex min-w-0 shrink-0 items-center gap-1", !multiline && "max-w-[48%]")}>
        <span className="shrink-0 text-muted-foreground"><FieldIcon kind={field.kind} size={15} /></span>
        <span className="truncate" title={field.name}>{field.name}：</span>
      </span>}
      <div ref={cell} style={editing ? { minHeight: editHeight } : undefined}
        className={cn("sheet-card-cell min-w-0 flex-1",
          editing ? "rounded-sm bg-accent/60 ring-1 ring-border" : !direct && "overflow-hidden [&>span]:truncate [&>a]:truncate",
          (multiline || (primary && field.kind === "text")) && !editing && "[&>span]:line-clamp-2 [&>span]:whitespace-normal [&>span]:break-words")}>
        {editable && control === "progress" ? (
          <ProgressControl compact field={field} value={raw} disabled={busy} onChange={setValue} onCommit={commit} />
        ) : editable && control === "rating" ? (
          <RatingControl compact field={field} value={raw} disabled={busy} onChange={next => void commit(next)} />
        ) : editable && control === "checkbox" ? (
          <Checkbox nativeButton render={<button type="button" />} className="size-3.5 after:-inset-1.5"
            aria-label={`切换${field.name}`} readOnly={busy} checked={Boolean(raw)} onCheckedChange={checked => void commit(checked)} />
        ) : editing ? (
          <CellEditor
            field={field} value={value} auth={auth} onChange={setValue}
            onCancel={() => setEditHeight(null)} onCommit={commit}
          />
        ) : row.values[field.id] != null ? (
          <CellValue
            field={field}
            value={row.values[field.id]}
            interactive={!readOnly}
          />
        ) : (
          <span className={primary ? "text-foreground" : "text-muted-foreground"}>
            {primary ? "未命名记录" : "—"}
          </span>
        )}
        {editable && !direct && !editing ? <Button
          ref={trigger}
          size="icon-xs"
          title={`编辑${field.name}`}
          className="sheet-card-edit-trigger absolute end-0 bg-card text-muted-foreground opacity-0 group-hover/field:opacity-100 focus-visible:opacity-100 pointer-coarse:static pointer-coarse:ms-auto pointer-coarse:opacity-100"
          aria-label={`编辑${field.name}`}
          disabled={busy}
          onClick={event => { event.stopPropagation(); edit(); }} variant="ghost"
        ><Pencil size={14} /></Button> : null}
      </div>
    </div>
  );
});

type ColumnProps = {
  controller: SheetController;
  view: View;
  fields: Field[];
  group: BoardGroup;
  groupField: Field;
  drag: React.RefObject<{ row: Row; group: string; field: string } | null>;
  readOnly: boolean;
  onRecord: (target: RecordTarget) => void;
  onEditGroup?: (target: HTMLButtonElement) => void;
};
function ColumnRecords({
  controller: c,
  view,
  fields,
  group,
  groupField,
  drag,
  readOnly,
  onRecord,
}: ColumnProps) {
  const [cursor, setCursor] = useState(""),
    [previous, setPrevious] = useState<string[]>([]),
    scroll = useRef<HTMLDivElement>(null);
  const cursorScope = JSON.stringify([view.id, queryVersion(c.meta.data, view), c.meta.data!.order_revision ?? 0, c.search]);
  const previousScope = useRef(cursorScope);
  const currentCursor = previousScope.current === cursorScope ? cursor : "";
  const column = boardColumnQuery(c.api, c.auth.workspaceId, c.meta.data!, view, c.search, group.id, currentCursor);
  const query = useQuery(column);
  const rows = query.data?.items.map(c.overlay) ?? [];
  const virtual = useVirtualizer({
    count: rows.length,
    getScrollElement: () => scroll.current,
    estimateSize: () => 56 + Math.max(fields.length - 1, 0) * 31,
    getItemKey: (index) => rows[index].id,
    overscan: 3,
  });
  useViewScroll(scroll);
  useEffect(() => {
    const expired = currentCursor && query.error instanceof ApiError && query.error.status === 422;
    if (previousScope.current === cursorScope && !expired) return;
    previousScope.current = cursorScope;
    scroll.current?.scrollTo({ top: 0 });
    setCursor("");
    setPrevious([]);
  }, [cursorScope, currentCursor, query.error]);
  function goToPage(next: string) {
    scroll.current?.scrollTo({ top: 0 });
    setCursor(next);
  }
  return (
    <>
      <div
        ref={scroll}
        className="sheet-board-cards"
        aria-busy={query.isFetching}
      >
        <div style={{ height: virtual.getTotalSize(), position: "relative" }}>
          {virtual.getVirtualItems().map((item) => {
            const row = rows[item.index];
            return (
              <div
                key={row.id}
                ref={virtual.measureElement}
                data-index={item.index}
                className="sheet-board-item"
                style={{ transform: `translateY(${item.start}px)` }}
              >
                <Card render={<article />} appearance="panel"
                  className="sheet-board-card group/card relative flex cursor-pointer flex-col gap-1.5 p-3 [&>.sheet-card-title]:mb-1.5"
                  draggable={!readOnly && !c.busy && !c.hasPending && !KINDS[groupField.kind].system}
                  onDragStart={event => {
                    drag.current = { row, group: group.id, field: groupField.id };
                    event.dataTransfer.effectAllowed = "move";
                    event.dataTransfer.setData(RECORD_TRANSFER, dragPayload(c.meta.data!.id, row));
                  }}
                  onDragEnd={() => { drag.current = null; }}
                  onClick={(e) => {
                    if (!(e.target as HTMLElement).closest("button,a,input,textarea,select"))
                      onRecord({ row, trigger: e.currentTarget.querySelector(".sheet-card-inspect"), column });
                  }}
                >
                  {!fields.length && <span className="me-6 text-sm text-muted-foreground">查看记录</span>}
                  {fields.map((field, index) => (
                    <BoardCell
                      key={field.id}
                      auth={c.auth}
                      change={c.change}
                      busy={c.busy || c.hasPending}
                      field={field}
                      row={row}
                      readOnly={readOnly}
                      primary={index === 0}
                    />
                  ))}
                  <Button size="icon-xs" variant="ghost" aria-haspopup="dialog" aria-label="查看记录详情" title="查看记录详情"
                    className={cn("sheet-card-inspect absolute end-2 top-3 text-muted-foreground group-hover/card:opacity-100 focus-visible:opacity-100 pointer-coarse:opacity-100",
                      fields.length > 0 && "opacity-0")}
                    onClick={event => { event.stopPropagation(); onRecord({ row, trigger: event.currentTarget, column }); }}>
                    <Expand />
                  </Button>
                </Card>
              </div>
            );
          })}
        </div>
        {query.isError && <Button size="sm" variant="ghost" onClick={() => void query.refetch()}>重新加载</Button>}
        {!query.isFetching && !query.isError && !rows.length && readOnly && (
          <p className={cn(sheetMutedClassName, "p-2")}>暂无记录</p>
        )}
      </div>
      {(previous.length > 0 || query.data?.next_cursor) && (
        <Pagination
          label="表格看板分组分页"
          className="justify-between pt-2"
          hasPrevious={previous.length > 0 && !query.isFetching}
          hasNext={!!query.data?.next_cursor && !query.isFetching}
          onPrevious={() => {
            goToPage(previous.at(-1)!);
            setPrevious(previous.slice(0, -1));
          }}
          onNext={() => {
            setPrevious([...previous, cursor]);
            goToPage(query.data!.next_cursor);
          }}
        />
      )}
    </>
  );
}
function Column(props: ColumnProps & {
  leading: boolean;
  reorder: ReturnType<typeof usePointerReorder>;
  moveBy: (delta: number) => void;
  sortable: boolean;
}) {
  const { controller: c, group, groupField, readOnly, reorder, drag } = props,
    element = useRef<HTMLElement>(null),
    [visible, setVisible] = useState(
      // 首列在初始视口内，已有预取数据时无需等待首次交叉观察通知。
      props.leading || typeof IntersectionObserver === "undefined",
    );
  useEffect(() => {
    if (!element.current || typeof IntersectionObserver === "undefined") return;
    const observer = new IntersectionObserver(
      (entries) => setVisible(entries.some((entry) => entry.isIntersecting)),
      {
        root: element.current.closest(".sheet-board"),
        rootMargin: "0px 280px",
      },
    );
    observer.observe(element.current);
    return () => observer.disconnect();
  }, []);
  const [collapsed, setCollapsed] = useState(false);
  const groupMenu = useRef<HTMLButtonElement>(null);
  const count = c.stats.data ? c.stats.data.groups.find(g => g.value === group.id)?.count ?? 0 : "…";
  const assignable = !readOnly && !KINDS[groupField.kind].system && !group.missing;
  const disabled = c.busy || c.hasPending;
  function add() {
    void c.change([{
      id: newUUID(), version: 0, values: { [groupField.id]: groupValue(groupField, group.id) },
    }]).catch(reportError);
  }
  const label = group.id && ["person", "created_by", "updated_by"].includes(groupField.kind)
    ? <PersonChip {...group} avatar_asset_id={visible ? group.avatar_asset_id : undefined} /> : <OptionBadge {...group} />;
  return (
    <section
      ref={element}
      className="sheet-board-column rounded-lg forced-colors:border"
      style={{ "--lane": `var(--sheet-${group.color}, var(--sheet-gray))` } as CSSProperties}
      aria-label={group.label}
      data-reorder-id={group.id}
      data-drop={reorder.target?.id === group.id ? (reorder.target.after ? "after" : "before") : undefined}
      onDragOver={event => {
        if (assignable && !disabled && drag.current) event.preventDefault();
      }}
      onDrop={event => {
        event.preventDefault();
        const source = drag.current;
        drag.current = null;
        if (!assignable || disabled || !source || source.group === group.id || source.field !== groupField.id ||
            event.dataTransfer.getData(RECORD_TRANSFER) !== dragPayload(c.meta.data!.id, source.row)) return;
        const { row } = source;
        const value = groupValue(groupField, group.id, row.values[groupField.id], source.group);
        void c.change([{ id: row.id, version: row.version, values: { [groupField.id]: value } }]).catch(reportError);
      }}
    >
      <header className="flex h-9 shrink-0 items-center gap-1 ps-2 pe-1">
        {props.sortable ? (
          <Button variant="ghost" size="sm"
            className="group/handle min-w-0 flex-1 touch-none cursor-grab justify-start gap-1.5 px-1 active:cursor-grabbing"
            aria-label={`拖动${group.label}列排序`} title="拖动调整列顺序，或使用左右方向键"
            aria-disabled={disabled}
            onPointerDown={event => { if (!disabled) reorder.start(event, group.id); }}
            onKeyDown={event => {
              if (disabled || !["ArrowLeft", "ArrowRight"].includes(event.key)) return;
              event.preventDefault();
              event.stopPropagation();
              props.moveBy(event.key === "ArrowLeft" ? -1 : 1);
            }}>
            <GripVertical className="size-3.5 shrink-0 text-muted-foreground opacity-60 group-hover/handle:opacity-100" />
            {label}
            <span className="shrink-0 text-sm text-muted-foreground tabular-nums">{count}</span>
          </Button>
        ) : <>{label}<span className="text-sm text-muted-foreground tabular-nums">{count}</span></>}
        <ActiveViewOnly><DropdownMenu>
          <DropdownMenuTrigger render={<Button ref={groupMenu} variant="ghost" size="icon-sm" className="ms-auto text-muted-foreground" aria-label={group.label + "分组操作"}>
            <MoreHorizontal />
          </Button>} />
          <DropdownMenuContent align="end" size="sm">
            <DropdownMenuItem onClick={() => setCollapsed(!collapsed)}>{collapsed ? "展开记录" : "收起记录"}</DropdownMenuItem>
            {!readOnly && props.onEditGroup && <DropdownMenuItem disabled={c.busy} onClick={() => {
              if (groupMenu.current) props.onEditGroup?.(groupMenu.current);
            }}>编辑分组字段</DropdownMenuItem>}
          </DropdownMenuContent>
        </DropdownMenu></ActiveViewOnly>
      </header>
      {!collapsed && <>
        {visible ? <ColumnRecords {...props} /> : <div className="sheet-board-cards" />}
        {assignable && <Button variant="ghost" size="sm" className="mx-2 mb-1 h-8 text-muted-foreground hover:bg-card/70 pointer-coarse:h-10"
          aria-label={`在${group.label}添加记录`} title={`在${group.label}添加记录`} disabled={c.busy || c.hasPending} onClick={add}>
          <Plus className="size-[18px]" />
        </Button>}
      </>}
    </section>
  );
}
export function SheetBoard({
  controller,
  fields,
  readOnly,
  onRecord,
  onEditGroup,
  onOrder,
}: {
  controller: SheetController;
  fields: Field[];
  readOnly: boolean;
  onRecord: ColumnProps["onRecord"];
  onOrder?: (order: string[]) => Promise<unknown>;
  onEditGroup?: (target: HTMLButtonElement) => void;
}) {
  const view = controller.view!;
  const field = fields.find(f => f.id === view.group_field_id);
  const drag = useRef<{ row: Row; group: string; field: string } | null>(null);
  const [preview, setPreview] = useState<{ field: string; ids: string[] } | null>(null);
  const groups = field
    ? boardGroups(preview?.field === field.id ? { ...view, group_order: preview.ids } : view, field, controller.stats.data?.groups)
    : [];
  const board = useRef<HTMLDivElement>(null);
  useViewScroll(board);
  function reorderColumn(id: string, target: string, after: boolean) {
    if (!field || !onOrder || readOnly || controller.busy || controller.hasPending || preview) return;
    const ids = moveGroup(groups, id, target, after);
    if (!ids) return;
    setPreview({ field: field.id, ids });
    void onOrder(ids).catch(reportError).finally(() => setPreview(null));
  }
  const reorder = usePointerReorder(reorderColumn, true);
  if (!field)
    return <div className="px-8 py-16 text-center text-(--muted-foreground)">请选择一个分组字段</div>;
  // The lane header already names the grouping value. Filter it out
  // before applying the card limit. The detail drawer still gets all fields.
  const visibleFields = view.field_ids
    .filter(id => id !== view.group_field_id)
    .flatMap(id => fields.find(candidate => candidate.id === id) ?? [])
    .slice(0, CARD_FIELDS);
  return (
    <div ref={board} data-reorder-scope="board-columns"
      className="sheet-board @container/board flex min-h-0 flex-1 items-start gap-2 overflow-auto bg-card px-3 pt-1 pb-2 min-[769px]:px-5">
      {groups.map(
        (group, index) => (
          <Column
            leading={index === 0}
            key={view.id + ":" + field.id + ":" + group.id}
            groupField={field}
            drag={drag}
            reorder={reorder}
            sortable={!readOnly && !!onOrder && groups.length > 1}
            moveBy={delta => {
              const neighbor = groups[index + delta];
              if (neighbor) reorderColumn(group.id, neighbor.id, delta > 0);
            }}
            controller={controller}
            view={view}
            fields={visibleFields}
            onEditGroup={onEditGroup}
            group={group}
            readOnly={readOnly}
            onRecord={onRecord}
          />
        ),
      )}
    </div>
  );
}
