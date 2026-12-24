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
import { Expand, MoreHorizontal, Pencil, Plus } from "@orbis/ui/icons";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@orbis/ui/dropdown-menu";
import type { RecordTarget } from "./SheetRecordDrawer";
import { FieldIcon } from "./FieldIcon";
import { CellValue, OptionBadge } from "./Cell";
import { isIncompleteEmail } from "./email";
import { cellEditorKind } from "./cell-editor-kind";
import { ProgressControl, RatingControl } from "./CellControls";
import { CellEditor } from "./CellEditor";
import {
  parseCell,
  type Field,
  type Row,
  type Value,
  type View,
} from "./model";
import { queryVersion } from "./sheet-cache";
import { boardColumnQuery, type SheetController } from "./use-sheet";

const INLINE_TEXT_LIMIT = 12;
const CARD_FIELDS = 5;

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
  group: { id: string; label: string; color: string };
  readOnly: boolean;
  onRecord: (target: RecordTarget) => void;
  onEditGroup?: (target: HTMLButtonElement) => void;
};
function ColumnRecords({
  controller: c,
  view,
  fields,
  group,
  readOnly,
  onRecord,
}: ColumnProps) {
  const id = c.meta.data!.id,
    [cursor, setCursor] = useState(""),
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
    estimateSize: () => 56 + Math.max(Math.min(fields.length, CARD_FIELDS) - 1, 0) * 31,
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
                  draggable={!readOnly && !c.busy && !c.hasPending}
                  onDragStart={(e) =>
                    e.dataTransfer.setData(
                      "application/orbis-sheet-record",
                      JSON.stringify({
                        sheet: id,
                        id: row.id,
                        version: row.version,
                      }),
                    )
                  }
                  onClick={(e) => {
                    if (!(e.target as HTMLElement).closest("button,a,input,textarea,select"))
                      onRecord({ row, trigger: e.currentTarget.querySelector(".sheet-card-inspect"), column });
                  }}
                >
                  {fields.slice(0, CARD_FIELDS).map((field, index) => (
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
                    className="sheet-card-inspect absolute end-2 top-3 text-muted-foreground opacity-0 group-hover/card:opacity-100 focus-visible:opacity-100 pointer-coarse:opacity-100"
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
function Column(props: ColumnProps & { leading: boolean }) {
  const { controller: c, view, group, readOnly } = props,
    id = c.meta.data!.id,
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
  function add() {
    void c.change([{
      id: newUUID(), version: 0, values: { [view.group_field_id]: group.id || null },
    }]).catch(reportError);
  }
  return (
    <section
      ref={element}
      className="sheet-board-column rounded-lg forced-colors:border"
      style={{ "--lane": `var(--sheet-${group.color}, var(--sheet-gray))` } as CSSProperties}
      aria-label={group.label}
      onDragOver={(e) => {
        if (!readOnly) e.preventDefault();
      }}
      onDrop={(e) => {
        e.preventDefault();
        if (readOnly || c.busy || c.hasPending) return;
        const raw = e.dataTransfer.getData("application/orbis-sheet-record");
        if (raw.length > 512) return;
        try {
          const value = JSON.parse(raw) as {
            sheet: string;
            id: string;
            version: number;
          };
          if (value.sheet !== id) return;
          void c
            .change([
              {
                id: value.id,
                version: value.version,
                values: { [view.group_field_id]: group.id || null },
              },
            ])
            .catch(reportError);
        } catch {
          /* Unrelated drag sources do not carry a record command. */
        }
      }}
    >
      <header className="flex h-9 shrink-0 items-center gap-2 ps-3 pe-2">
        <OptionBadge {...group} />
        <span className="text-sm text-muted-foreground tabular-nums">{count}</span>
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
        {!readOnly && <Button variant="ghost" size="sm" className="mx-2 mb-1 h-8 text-muted-foreground hover:bg-card/70 pointer-coarse:h-10"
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
}: {
  controller: SheetController;
  fields: Field[];
  readOnly: boolean;
  onRecord: ColumnProps["onRecord"];
  onEditGroup?: (target: HTMLButtonElement) => void;
}) {
  const view = controller.view!,
    field = fields.find((f) => f.id === view.group_field_id);
  if (!field)
    return (
      <div className="px-8 py-16 text-center text-(--muted-foreground)">
        选择一个单选字段进行分组，即可开始使用看板。
      </div>
    );
  const visibleFields = view.field_ids.flatMap(id => fields.find(candidate => candidate.id === id) ?? []);
  const ungrouped = { id: "", label: "未分组", color: "gray" };
  // 未分组为空时，将投放目标留在末尾，让第一屏先展示已有分组。
  const hasUngrouped = controller.stats.data?.groups.some(group => !group.value && group.count > 0);
  const groups = hasUngrouped ? [ungrouped, ...field.options] : [...field.options, ungrouped];
  return (
    <div className="sheet-board @container/board flex min-h-0 flex-1 items-start gap-2 overflow-auto bg-card px-3 pt-1 pb-2 min-[769px]:px-5">
      {groups.map(
        (group, index) => (
          <Column
            leading={index === 0}
            key={view.id + ":" + group.id}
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
