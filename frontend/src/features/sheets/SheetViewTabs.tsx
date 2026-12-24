import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { cn } from "@orbis/ui/cn";
import { Button } from "@orbis/ui/button";
import { FileInput, MoreVertical, Plus, SquareKanban, Table2 } from "@orbis/ui/icons";
import { Input } from "@orbis/ui/input";
import { Separator } from "@orbis/ui/separator";
import { Tabs, TabsList, TabsTrigger } from "@orbis/ui/tabs";
import type { Form, View } from "./model";
import { anchorAt } from "./Popover";
import type { SheetMenu } from "./SheetWorkspaceMenu";
import { moveRelative } from "./relative-order";
import { usePointerReorder } from "./use-pointer-reorder";
import { reportError } from "../../shared/api/request-feedback";
import { SolidIcon } from "./FieldIcon";
import { sheetViewBarClassName } from "./sheet-chrome";

type Props = {
  views: View[];
  forms?: Form[];
  activeId: string;
  editable: boolean;
  status?: string;
  rename: View | null;
  onRename: (next: View | null) => void;
  onSaveName: (next: View) => void;
  onOrder?: (next: View[]) => Promise<unknown>;
  onSelect: (id: string) => void;
  onIntent: (view: View) => void;
  onMenu: (menu: SheetMenu) => void;
};

const tabIcon = { grid: Table2, kanban: SquareKanban, form: FileInput };

export function SheetViewTabs({ views: savedViews, onOrder, forms = [], activeId, editable, status, rename, onRename, onSaveName, onSelect, onIntent, onMenu }: Props) {
  const [preview, setPreview] = useState<View[] | null>(null);
  const views = preview ?? savedViews;
  const sortable = editable && !!onOrder && !rename && !preview && views.length > 1;
  function move(id: string, target: string, after: boolean) {
    if (!sortable || !onOrder) return;
    const next = moveRelative(views, id, target, after);
    if (!next) return;
    setPreview(next);
    void onOrder(next).catch(reportError).finally(() => setPreview(null));
  }
  const reorder = usePointerReorder(move, true);
  const pressed = useRef<string | null>(null);
  const strip = useRef<HTMLDivElement>(null);
  const intent = useRef<ReturnType<typeof setTimeout> | null>(null);
  function cancelIntent() {
    if (intent.current !== null) clearTimeout(intent.current);
    intent.current = null;
  }
  useEffect(() => cancelIntent, [activeId, views]);
  const activeIndex = views.findIndex(view => view.id === activeId);
  const currentView = views[activeIndex];
  const tabs = [
    ...views.map(view => ({ id: view.id, name: view.name, kind: view.kind, view })),
    ...forms.map(form => ({ id: form.id, name: form.config.title, kind: "form" as const, view: null })),
  ];

  useLayoutEffect(() => {
    // 只滚动横向视图栏，嵌入表格挂载时不要移动外层文档。
    if (rename) return;
    const bar = strip.current;
    const current = bar?.querySelector<HTMLElement>('[role="tab"][aria-selected="true"]');
    if (!bar || !current) return;
    const left = current.getBoundingClientRect().left - bar.getBoundingClientRect().left;
    const overflow = left + current.offsetWidth + parseFloat(getComputedStyle(bar).paddingInlineEnd) - bar.clientWidth;
    if (left < 0) bar.scrollLeft += left;
    else if (overflow > 0) bar.scrollLeft += overflow;
  }, [activeId, rename?.id, activeIndex]);

  return (
    <nav className={sheetViewBarClassName} aria-label="视图">
      <Tabs ref={strip} data-reorder-scope="sheet-views" value={activeId} className="isolate h-full min-w-0 items-center gap-0 overflow-x-auto overflow-y-hidden overscroll-x-contain pe-2 [scrollbar-width:thin] data-horizontal:flex-row"
        onValueChange={(id, details) => {
          // A pointer press can become a drag. Keep the roving focus index in
          // sync, but defer activation until we know it was a click.
          if (pressed.current === id && details.event.type === "focusin") {
            details.cancel();
            return;
          }
          if (typeof id === "string") onSelect(id);
        }}>
        {/* 页签、菜单和重命名框按视图顺序排列，tablist 内只放页签。 */}
        <TabsList variant="attached" activateOnFocus aria-label="数据表视图" className="contents">
          {tabs.map(({ id, name, kind, view }, order) => {
            const Icon = tabIcon[kind];
            const selected = id === activeId;
            return (
              <TabsTrigger key={id} value={id} title={name} aria-label={name}
                onPointerEnter={event => {
                  cancelIntent();
                  if (!selected && view && event.pointerType !== "touch") {
                    intent.current = setTimeout(() => onIntent(view), 150);
                  }
                }}
                data-reorder-id={view ? id : undefined}
                data-drop={reorder.target?.id === id ? (reorder.target.after ? "after" : "before") : undefined}
                onPointerLeave={cancelIntent}
                onPointerDown={event => {
                  cancelIntent();
                  if (event.button !== 0) return;
                  reorder.dragged.current = false;
                  // Touch can still pan the strip from the label. The icon is
                  // a dedicated drag handle on touch screens.
                  if (event.pointerType === "touch" && !(event.target as Element).closest("[data-tab-handle]")) return;
                  if (sortable && view) {
                    pressed.current = id;
                    reorder.start(event, id, true);
                  }
                }}
                onLostPointerCapture={() => { pressed.current = null; }}
                onClickCapture={event => {
                  // Pointer capture also produces a click after drop. It must
                  // not activate an inactive tab or navigate away from edits.
                  if (event.detail && reorder.dragged.current) {
                    event.preventDefault();
                    event.stopPropagation();
                    reorder.dragged.current = false;
                    strip.current?.querySelector<HTMLElement>('[role="tab"][aria-selected="true"]')?.focus({ preventScroll: true });
                  }
                }}
                aria-keyshortcuts={sortable && view ? "Alt+Shift+ArrowLeft Alt+Shift+ArrowRight" : undefined}
                onKeyDown={event => {
                  if (!sortable || !view || !event.altKey || !event.shiftKey ||
                      !["ArrowLeft", "ArrowRight"].includes(event.key)) return;
                  event.preventDefault();
                  event.stopPropagation();
                  event.preventBaseUIHandler();
                  const delta = event.key === "ArrowLeft" ? -1 : 1;
                  const neighbor = views[order + delta];
                  if (neighbor) move(id, neighbor.id, delta > 0);
                }}
                onClick={selected ? () => onSelect(id) : undefined}
                style={{ order }} className={cn("data-active:text-(--ob-icon-blue) data-active:hover:text-(--ob-icon-blue) max-w-[min(15rem,100%)] @max-[22rem]/views:gap-1 @max-[22rem]/views:ps-2 @max-[22rem]/views:text-[13px]",
                  editable && view && "pe-8 pointer-coarse:pe-10",
                  sortable && view && "cursor-grab active:cursor-grabbing",
                  "data-[drop=before]:shadow-[inset_3px_0_var(--ob-icon-blue)] data-[drop=after]:shadow-[inset_-3px_0_var(--ob-icon-blue)]",
                  "@max-[22rem]/views:pe-2 @max-[22rem]/views:pointer-coarse:pe-2",
                  "@max-[16.5rem]/views:px-1 @max-[16.5rem]/views:pointer-coarse:pe-1",
                  "@max-[15.5rem]/views:px-[3px] @max-[15.5rem]/views:pointer-coarse:pe-[3px] @max-[15.5rem]/views:text-xs",
                  rename?.id === id && "hidden")}>
                <span aria-hidden="true" data-tab-handle="" className={cn("inline-flex shrink-0 @max-[15.5rem]/views:hidden", sortable && view && "touch-none")}>
                  {selected ? <SolidIcon kind={kind} /> : <Icon aria-hidden="true" />}
                </span>
                <span className="truncate">{name}</span>
              </TabsTrigger>
            );
          })}
        </TabsList>
        {editable && views.map((view, order) => rename?.id === view.id ? (
          <Input key={view.id} autoFocus size="sm" style={{ order }} className="w-32 shrink-0" aria-label="视图名称" value={rename.name}
            onChange={event => onRename({ ...rename, name: event.target.value })}
            onKeyDown={event => {
              if (event.nativeEvent.isComposing) return;
              if (event.key === "Escape") { event.stopPropagation(); onRename(null); }
              if (event.key === "Enter") event.currentTarget.blur();
            }}
            onBlur={() => {
              const trimmed = rename.name.trim();
              if (trimmed && trimmed !== view.name) onSaveName({ ...rename, name: trimmed });
              else onRename(null);
            }} />
        ) : (
          <Button key={view.id} data-reorder-id={view.id} style={{ order }} variant="ghost" size="icon-xs" aria-label={view.name + "操作"} aria-haspopup="dialog"
            className="relative z-2 -ms-7 me-1 text-muted-foreground pointer-coarse:-ms-9 pointer-coarse:size-8 @max-[22rem]/views:hidden"
            onClick={event => onMenu({ kind: "view", view, anchor: anchorAt(event.currentTarget) })}>
            <MoreVertical />
          </Button>
        ))}
      </Tabs>
      {editable && <>
        {currentView && !rename && <Button variant="ghost" size="icon" className="@min-[22rem]/views:hidden"
          aria-label={currentView.name + "操作"} aria-haspopup="dialog"
          onClick={event => onMenu({ kind: "view", view: currentView, anchor: anchorAt(event.currentTarget) })}>
          <MoreVertical />
        </Button>}
        <Separator className="mx-1 h-4 data-vertical:self-center @max-[22rem]/views:mx-0" orientation="vertical" aria-hidden="true" />
        <Button size="icon" variant="ghost" aria-label="添加视图" title="添加视图" aria-haspopup="dialog"
          onClick={event => onMenu({ kind: "add", anchor: anchorAt(event.currentTarget) })}>
          <Plus />
        </Button>
      </>}
      {status && <span className="ms-auto w-12 shrink-0 text-end whitespace-nowrap text-xs" role="status">{status}</span>}
    </nav>
  );
}
