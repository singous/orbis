import { Separator } from "@orbis/ui/separator";
import { cn } from "@orbis/ui/cn";
import { sheetMenuClassName, sheetMenuActionClassName } from "./sheet-chrome";
import { ArrowDown, ArrowLeft, ArrowRight, ArrowUp, Columns3, Copy, FileInput, Filter, Group, SquareKanban, Pencil, Table2, Trash2 } from "@orbis/ui/icons";
import { Fragment } from "react";
import { releaseFeatures } from "../../shared/release-features";
import { Button } from "@orbis/ui/button";
import { Popover, type Anchor } from "./Popover";
import { canGroup } from "./grouping";
import { COLORS, KINDS, type Field, type View } from "./model";

export type SheetMenu = { anchor: Anchor } & (
  | { kind: "field" | "color"; field: Field }
  | { kind: "view"; view: View }
  | { kind: "add" }
);

type Props = {
  viewKind?: View["kind"];
  menu: SheetMenu;
  busy: boolean;
  fieldCount: number;
  visibleFieldCount: number;
  viewCount: number;
  onClose: () => void;
  onRename: (view: View) => void;
  onDuplicate: (view: View) => void;
  onDelete: (view: View) => void;
  onAdd: (kind: "grid" | "kanban" | "form") => void;
  onColor: (fieldID: string, color: string) => void;
  onFieldAction: (action: string, field: Field, anchor: Anchor) => void;
};

/** Present menu choices; the workspace owns mutations and navigation. */
export function SheetWorkspaceMenu({ viewKind = "grid", menu, busy, fieldCount, visibleFieldCount, viewCount,
  onClose, onRename, onDuplicate, onDelete, onAdd, onColor, onFieldAction }: Props) {
  return (
    <Popover
      anchor={menu.anchor}
      label={menu.kind === "field" ? "列操作" : "视图操作"}
      onClose={() => onClose()}
    >
      <div className={sheetMenuClassName} role="menu">
        {menu.kind === "color" &&
          COLORS.map((color, i) => (
            <Button className={sheetMenuActionClassName}
              size="sm"
              role="menuitem"
              key={color}
              style={{ color: `var(--sheet-ink-${color})` }}
              onClick={() => {
                onClose();
                onColor(menu.field.id, color);
              }} variant="ghost"
            >
              {["绿色", "黄色", "蓝色", "紫色", "粉色", "默认"][i]}
            </Button>
          ))}
        {menu.kind === "add" && (
          <>
            {(["grid", "kanban", "form"] as const).filter(kind => releaseFeatures.sheetForms || kind !== "form").map((kind) => (
              <Button className={sheetMenuActionClassName}
                size="sm"
                role="menuitem"
                key={kind}
                onClick={() => onAdd(kind)} variant="ghost"
              >
                {kind === "grid" ? (
                  <Table2 size={15} />
                ) : kind === "kanban" ? (
                  <SquareKanban size={15} />
                ) : (
                  <FileInput size={15} />
                )}
                {kind === "grid"
                  ? "表格视图"
                  : kind === "kanban"
                    ? "看板视图"
                    : "表单"}
              </Button>
            ))}
          </>
        )}
        {menu.kind === "view" && (
          <>
            <Button className={sheetMenuActionClassName}
              size="sm"
              role="menuitem"
              onClick={() => {
                onRename(menu.view);
                onClose();
              }} variant="ghost"
            >
              <Pencil size={14} />
              重命名视图
            </Button>
            <Button className={sheetMenuActionClassName}
              size="sm"
              role="menuitem"
              onClick={() => {
                onClose();
                onDuplicate(menu.view);
              }} variant="ghost"
            >
              <Copy size={14} />
              复制视图
            </Button>
            <Button className={sheetMenuActionClassName}
              size="sm"
              role="menuitem"
              disabled={viewCount < 2}
              onClick={() => {
                onClose();
                onDelete(menu.view);
              }} variant="ghost"
            >
              <Trash2 size={14} />
              删除视图
            </Button>
          </>
        )}
        {menu.kind === "field" &&
          [
            { id: "edit", label: "编辑列", icon: Pencil },
            { id: "copy", label: "复制列", icon: Copy },
            { id: "left", label: "向左插入列", icon: ArrowLeft },
            { id: "right", label: "向右插入列", icon: ArrowRight },
            { id: "group", label: "按本列分组", icon: Group },
            { id: "filter", label: "按本列筛选", icon: Filter },
            { id: "asc", label: "升序", icon: ArrowUp },
            { id: "desc", label: "降序", icon: ArrowDown },
            { id: "duplicates", label: "高亮重复值", icon: Copy },
            { id: "color", label: "文本颜色", icon: Pencil },
            { id: "hide", label: "隐藏列", icon: Columns3 },
            { id: "delete", label: "删除列", icon: Trash2 },
          ].map((item) => (
            <Fragment key={item.id}>{["left", "group", "delete"].includes(item.id) && <Separator className="my-2" />}<Button className={cn(sheetMenuActionClassName, item.id === "delete" && "text-(--destructive)")}
              size="sm"
              role="menuitem"
              key={item.id}
              disabled={
                busy ||
                (item.id === "group" && !canGroup(menu.field.kind, viewKind)) ||
                (item.id === "filter" && (KINDS[menu.field.kind].system || KINDS[menu.field.kind].multiple)) ||
                (["asc", "desc", "duplicates"].includes(item.id) &&
                  KINDS[menu.field.kind].multiple) ||
                (item.id === "duplicates" &&
                  KINDS[menu.field.kind].system) ||
                (item.id === "delete" && fieldCount <= 1) ||
                (item.id === "hide" && visibleFieldCount <= 1)
              }
              onClick={() => onFieldAction(item.id, menu.field, menu.anchor)} variant="ghost"
            >
              <item.icon size={14} />
              {item.label}
            </Button></Fragment>
          ))}
      </div>
    </Popover>
  );
}
