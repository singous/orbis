import type { Field, Row } from "./model";

const GROUP_HEADING_HEIGHT = 48;
const ADD_RECORD_HEIGHT = 32;

type Group = { id: string; label: string; color: string; count: number };
type GridItem =
  | { kind: "heading" | "add"; group: Group; key: string; height: number }
  | { kind: "record"; key: string; height: number; index: number; sourceIndex: number; number: number };

type LayoutOptions = {
  source: Row[];
  groupField?: Field;
  counts?: { value: string; count: number }[];
  collapsed: ReadonlySet<string>;
  rowHeight: number;
  rowOffset: number;
  editable: boolean;
  includeEmpty: boolean;
};

// 选区、复制和键盘移动只使用可见记录的下标。虚拟列表还包含分组标题和新增行。
export function gridRows({ source, groupField, counts, collapsed, rowHeight, rowOffset, editable, includeEmpty }: LayoutOptions) {
  const rows: Row[] = [];
  const items: GridItem[] = [];
  const slots: number[] = [];
  function append(row: Row, sourceIndex: number, number: number) {
    slots.push(items.length);
    items.push({ kind: "record", key: row.id, index: rows.length, sourceIndex, height: rowHeight, number });
    rows.push(row);
  }
  if (!groupField) {
    source.forEach((row, index) => append(row, index, rowOffset + index + 1));
    return { items, rows, slots };
  }
  const groups = new Map<string, number[]>();
  source.forEach((row, index) => {
    const id = String(row.values[groupField.id] ?? "");
    const indexes = groups.get(id);
    if (indexes) indexes.push(index);
    else groups.set(id, [index]);
  });
  // 分页和过滤时未读到某分组并不表示它为空。
  const totals = new Map(counts?.map(({ value, count }) => [value, count]));
  const options = new Map(groupField.options.map(option => [option.id, option]));
  if (includeEmpty) {
    for (const id of options.keys()) {
      if (!groups.has(id) && !totals.get(id)) groups.set(id, []);
    }
  }
  for (const [id, indexes] of groups) {
    const group = {
      ...(options.get(id) ?? { id, color: "gray", label: "未分组" }),
      count: totals.get(id) ?? indexes.length,
    };
    items.push({ kind: "heading", group, key: "heading:" + id, height: GROUP_HEADING_HEIGHT });
    if (collapsed.has(id)) continue;
    indexes.forEach((index, position) => append(source[index], index, position + 1));
    if (editable) items.push({ kind: "add", group, key: "add:" + id, height: ADD_RECORD_HEIGHT });
  }
  return { items, rows, slots };
}
