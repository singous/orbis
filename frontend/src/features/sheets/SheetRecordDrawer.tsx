import { useLayoutEffect, useState } from "react";
import { useQueries, useQuery } from "@tanstack/react-query";
import { Button } from "@orbis/ui/button";
import { cn } from "@orbis/ui/cn";
import { Table2, X } from "@orbis/ui/icons";
import { Sheet, SheetClose, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@orbis/ui/sheet";
import { CellValue } from "./Cell";
import { FieldIcon } from "./FieldIcon";
import type { Field, Row, View } from "./model";
import type { boardColumnQuery, SheetController } from "./use-sheet";

export type RecordTarget = {
  row: Row;
  trigger: HTMLElement | null;
  column?: ReturnType<typeof boardColumnQuery>;
};

type Props = RecordTarget & {
  title: string;
  view: View;
  fields: Field[];
  detail: ReturnType<SheetController["detailOptions"]>;
  overlay: SheetController["overlay"];
  onClose: () => void;
};

export function SheetRecordDrawer({ title, view, fields, row, trigger, column, detail, overlay, onClose }: Props) {
  // 抽屉在选择记录时才挂载，先让 Sheet 接收到从关闭到打开的状态变化。
  const [open, setOpen] = useState(false);
  useLayoutEffect(() => setOpen(true), []);

  // 先呈现已有列。记录投影缺少隐藏字段时，才补取这一行。
  const queries = column ? [{ ...column, enabled: false }] : [];
  const [source] = useQueries({ queries });
  const visible = source?.data?.items.find(item => item.id === row.id) ?? row;
  const missing = fields.some(field => !(field.id in visible.values));
  const full = useQuery({ ...detail, enabled: missing });
  const current = overlay(full.data && full.data.version >= visible.version ? full.data : visible);
  // 先沿用当前视图的字段顺序，隐藏列也可在详情中查看。
  const byId = new Map(fields.map(field => [field.id, field]));
  const ordered = view.field_ids.flatMap(id => {
    const field = byId.get(id);
    byId.delete(id);
    return field ?? [];
  });
  ordered.push(...byId.values());

  return <Sheet open={open} onOpenChange={setOpen} onOpenChangeComplete={shown => { if (!shown) onClose(); }}>
    <SheetContent side="right" showCloseButton={false} finalFocus={() => trigger?.isConnected ? trigger : true}
      className="sheet-record-panel sheet-data-theme gap-0 data-[side=right]:w-[min(100%,30rem)] data-[side=right]:sm:max-w-[30rem]">
      <SheetHeader className="shrink-0 flex-row items-center justify-between gap-3 border-b border-border px-5 py-3 sm:px-6">
        <SheetTitle className="flex items-center gap-2 text-sm font-semibold">
          <Table2 size={16} aria-hidden="true" className="text-(--ob-icon-blue)" />
          记录详情
        </SheetTitle>
        <SheetDescription className="sr-only">{title} · {view.name}</SheetDescription>
        <SheetClose render={<Button variant="ghost" size="icon" aria-label="关闭记录详情" title="关闭记录详情" className="-me-1 text-muted-foreground pointer-coarse:size-10" />}>
          <X size={18} aria-hidden="true" />
        </SheetClose>
      </SheetHeader>
      <dl tabIndex={0} className="focus-ring min-h-0 flex-1 focus-visible:-outline-offset-2 overflow-y-auto overscroll-contain px-5 pt-4 pb-[max(1.5rem,env(safe-area-inset-bottom))] sm:px-6">
        {ordered.map((field, index) => {
          const value = current.values[field.id];
          const empty = value == null || value === "" || (Array.isArray(value) && !value.length);
          const primary = index === 0 && field.kind === "text" && !empty;
          return <div key={field.id} className={cn("grid items-start gap-3 py-3",
            primary ? "mb-2 gap-2 border-b border-border pt-1 pb-5" : "grid-cols-[min(7.5rem,40%)_minmax(0,1fr)] sm:gap-5")}>
            <dt className="flex min-w-0 items-start gap-2 text-sm leading-5 text-muted-foreground [overflow-wrap:anywhere] [&>svg]:mt-0.5 [&>svg]:shrink-0">
              <FieldIcon kind={field.kind} size={16} />{field.name}
            </dt>
            <dd className={cn("min-w-0 whitespace-pre-wrap text-foreground [overflow-wrap:anywhere] [&>a]:text-(--ob-icon-blue) [&>a]:hover:underline",
              primary ? "text-xl leading-7 font-semibold" : "text-sm leading-5")}>
              {!(field.id in current.values) && missing
                ? full.isError
                  ? <Button size="sm" variant="ghost" onClick={() => void full.refetch()}>重试加载</Button>
                  : <span className="text-muted-foreground">加载中…</span>
                : empty && field.kind !== "checkbox"
                ? <span className="text-muted-foreground">—</span>
                : <CellValue field={field} value={value} expanded />}
            </dd>
          </div>;
        })}
      </dl>
    </SheetContent>
  </Sheet>;
}
