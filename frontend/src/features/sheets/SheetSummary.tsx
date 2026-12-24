import { Button } from "@orbis/ui/button";
import { ChevronDown } from "@orbis/ui/icons";
import { Popover, PopoverContent, PopoverTitle, PopoverTrigger } from "@orbis/ui/popover";
import type { Field, View } from "./model";
import { OptionBadge } from "./Cell";
import { boardGroups } from "./grouping";
import { ActiveViewOnly } from "./SheetViewPanels";
import { sheetStatusBarClassName } from "./sheet-chrome";


type Props = {
  view: View;
  groupField?: Field;
  total?: number;
  groups?: { value: string; count: number }[];
  selection?: string;
};

export function SheetSummary({ view, groupField, total, groups, selection }: Props) {
  const options = groupField && boardGroups(view, groupField, groups);
  return <footer className={sheetStatusBarClassName}>
    <ActiveViewOnly><Popover>
      <PopoverTrigger render={<Button variant="ghost" size="sm" className="gap-1 px-2 font-normal text-muted-foreground" title="查看记录统计">
        <span>{total != null ? `${total} 条记录` : "正在读取记录数…"}</span><ChevronDown />
      </Button>} />
      <PopoverContent side="top" align="start" size="sm" className="sheet-data-theme max-h-72 w-56 overflow-auto p-3 tabular-nums">
        <PopoverTitle className="text-sm">记录统计</PopoverTitle>
        <div className="flex justify-between"><span>记录数</span>{total ?? "…"}</div>
        <div className="flex justify-between"><span>显示字段</span>{view.field_ids.length}</div>
        {groupField && groups && <>
          <div className="truncate border-t pt-2 text-muted-foreground">{groupField.name}</div>
          {groups.map(({ value, count }) => {
            const option = options?.find(item => item.id === value);
            return <div className="flex items-center justify-between gap-2" key={value}>
              <OptionBadge label={option?.label ?? "未分组"} color={option?.color ?? "gray"} />{count}
            </div>;
          })}
        </>}
      </PopoverContent>
    </Popover></ActiveViewOnly>
    {selection && <span>{selection}</span>}
  </footer>;
}
