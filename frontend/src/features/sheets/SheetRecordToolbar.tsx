import { useRef } from "react";
import { Button } from "@orbis/ui/button";
import { cn } from "@orbis/ui/cn";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@orbis/ui/dropdown-menu";
import { AlignVerticalSpaceAround, ChevronDown, Columns3, FileInput, Filter, Layers, ArrowDownAZ, Plus, RefreshCw, Settings } from "@orbis/ui/icons";
import { SearchField } from "@orbis/ui/search-field";
import { Separator } from "@orbis/ui/separator";
import { Toolbar, ToolbarButton } from "@orbis/ui/toolbar";
import { Tooltip, TooltipContent, TooltipTrigger } from "@orbis/ui/tooltip";
import { releaseFeatures } from "../../shared/release-features";
import type { View } from "./model";
import type { SettingsMode } from "./ViewSettings";

const settings = [
  { mode: "columns", Icon: Settings, label: "字段管理" },
  { mode: "filter", Icon: Filter, label: "筛选" },
  { mode: "group", Icon: Layers, label: "分组" },
  { mode: "sort", Icon: ArrowDownAZ, label: "排序" },
  { mode: "height", Icon: AlignVerticalSpaceAround, label: "行高" },
] as const;

type Props = {
  embedded?: boolean;
  canEdit: boolean;
  busy?: boolean;
  view?: View;
  search?: string;
  activeMode?: SettingsMode;
  onSettings?: (mode: SettingsMode, target: HTMLButtonElement) => void;
  onSearch?: (value: string) => void;
  onAdd?: () => void;
  onNewField?: (target: HTMLButtonElement) => void;
  onRefresh?: () => void;
  onCreateForm?: () => void;
};

export function SheetRecordToolbar({
  embedded, canEdit, busy, view, search = "", activeMode, onSettings, onSearch, onAdd, onNewField, onRefresh, onCreateForm,
}: Props) {
  const tooltipHost = useRef<HTMLDivElement>(null);
  const menuTrigger = useRef<HTMLButtonElement>(null);
  const applied = {
    filter: Boolean(view?.filters.length), sort: Boolean(view?.sorts.length),
    group: Boolean(view?.group_field_id), columns: false, height: false,
  };

  return (
    <div className={cn("sheet-tools @container/tools relative flex shrink-0 items-center gap-1 bg-card text-muted-foreground", embedded ? "px-2" : "px-3 min-[769px]:px-4", "border-b", view?.kind === "kanban" ? "border-transparent" : "border-border")}>
      <Toolbar aria-label="记录操作" className="sheet-toolbar h-10 min-w-0 flex-1 overflow-x-auto overscroll-contain [scrollbar-width:none] @max-[25rem]/tools:gap-0 @max-[25rem]/tools:[&>button]:shrink @max-[25rem]/tools:[&>button]:min-w-6 pointer-coarse:h-11">
        {canEdit && <>
          <Tooltip>
            <TooltipTrigger render={<ToolbarButton disabled={!onAdd || busy} focusableWhenDisabled={false} aria-label="添加记录" onClick={onAdd}
              render={<Button variant="ghost" size="icon" className="text-(--ob-icon-blue)" />}>
              <Plus />
            </ToolbarButton>} />
            <TooltipContent container={tooltipHost} positionMethod="fixed">添加记录</TooltipContent>
          </Tooltip>
          <div className="me-1 flex shrink-0 items-center @max-[24rem]/tools:me-0">
            <DropdownMenu>
              <DropdownMenuTrigger render={<ToolbarButton ref={menuTrigger} disabled={busy || !onNewField} aria-label="更多新增操作" title="更多新增操作"
                render={<Button variant="ghost" size="icon-sm" className="text-(--ob-icon-blue)" />}>
                <ChevronDown />
              </ToolbarButton>} />
              <DropdownMenuContent align="start" size="sm" aria-label="新增操作">
                <DropdownMenuItem onClick={onAdd}><Plus />添加记录</DropdownMenuItem>
                <DropdownMenuItem onClick={() => menuTrigger.current && onNewField?.(menuTrigger.current)}><Columns3 />添加字段</DropdownMenuItem>
                {releaseFeatures.sheetForms && <DropdownMenuItem onClick={onCreateForm}><FileInput />生成表单</DropdownMenuItem>}
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </>}
        {settings.map(({ mode, Icon, label }) => {
          // 与表格保留相同的按钮占位，窄屏上其余操作不因行高入口消失而重新分配宽度。
          if (mode === "height" && view?.kind === "kanban") return <div key={mode} aria-hidden="true" className="w-8 min-w-6 border border-transparent" />;
          const active = activeMode === mode;
          return <Tooltip key={mode}>
            <TooltipTrigger render={<ToolbarButton aria-label={label} aria-haspopup="dialog" aria-expanded={active}
              disabled={!onSettings || !canEdit || busy} focusableWhenDisabled={false}
              onClick={event => onSettings?.(mode, event.currentTarget)}
              render={<Button size="icon" variant={applied[mode] ? "secondary" : "ghost"}
                className={cn(applied[mode] && "is-set text-(--ob-icon-blue)", applied[mode] && mode === "group" && "bg-(--sheet-amber) text-(--sheet-ink-amber)")} />}>
              <Icon />
            </ToolbarButton>} />
            <TooltipContent container={tooltipHost} positionMethod="fixed">{label}{applied[mode] ? " · 已启用" : ""}</TooltipContent>
          </Tooltip>;
        })}
      </Toolbar>
      <Tooltip>
        <TooltipTrigger render={<Button size="icon" variant="ghost" aria-label="刷新" disabled={!onRefresh} onClick={onRefresh}>
          <RefreshCw />
        </Button>} />
        <TooltipContent container={tooltipHost} positionMethod="fixed">刷新</TooltipContent>
      </Tooltip>
      <Separator orientation="vertical" aria-hidden="true" className="mx-1 h-4 data-vertical:self-center" />
      <SearchField type="text" autoComplete="off" aria-label="搜索记录" title="搜索记录" placeholder="搜索记录"
        value={search} disabled={!onSearch} onValueChange={value => onSearch?.(value)}
        className={cn("relative h-8 w-[min(14rem,65cqw)] shrink-0 pointer-coarse:h-10",
          !search && "not-focus-within:w-8 not-focus-within:border-transparent not-focus-within:bg-transparent not-focus-within:justify-center not-focus-within:px-0")}
        inputClassName={cn("h-full", !search && "not-focus:absolute not-focus:inset-0 not-focus:w-full not-focus:cursor-pointer not-focus:placeholder:text-transparent")}
        onKeyDown={event => {
          if (event.key !== "Escape" || event.nativeEvent.isComposing) return;
          event.stopPropagation();
          if (search) onSearch?.("");
          else event.currentTarget.blur();
        }} />
      <div ref={tooltipHost} className="absolute" />
    </div>
  );
}
