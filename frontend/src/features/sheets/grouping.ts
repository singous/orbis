import type { Field, Kind, Value, View } from "./model";

export type BoardGroup = Field["options"][number] & { missing?: boolean };

export function canGroup(kind: Kind, view: View["kind"]) {
  return kind === "select" || (view === "kanban" &&
    ["multi_select", "person", "checkbox", "rating", "created_by", "updated_by"].includes(kind));
}

export function groupBy(view: View, id: string): View {
  if (view.group_field_id === id) return view;
  return { ...view, group_field_id: id, group_order: undefined };
}

export function groupKeys(value: Value | undefined): string[] {
  if (Array.isArray(value)) return value.length ? value : [""];
  return [String(value ?? "")];
}

export function boardGroups(view: View, field: Field, counts: { value: string; count: number }[] = []): BoardGroup[] {
  const options: BoardGroup[] = field.kind === "checkbox" ? [
    { id: "true", label: "已勾选", color: "green" }, { id: "false", label: "未勾选", color: "gray" },
  ] : field.kind === "rating"
    ? Array.from({ length: 6 }, (_, n) => ({ id: String(n), label: n + " 星", color: "amber" }))
    : [...field.options];
  const ungrouped = { id: "", label: "未分组", color: "gray" };
  if (counts.some(g => !g.value && g.count)) options.unshift(ungrouped);
  else options.push(ungrouped);
  const available = new Map(options.map(option => [option.id, option]));
  // Records can outlive a member. Keep those cards accessible without
  // allowing new assignments to a departed member.
  for (const g of counts) {
    if (!available.has(g.value)) available.set(g.value, {
      id: g.value, label: "原成员", color: "gray", missing: true,
    });
  }
  const ordered: BoardGroup[] = [];
  for (const id of view.group_order ?? []) {
    const group = available.get(id);
    if (group) { ordered.push(group); available.delete(id); }
  }
  return [...ordered, ...available.values()];
}

export function moveGroup(groups: BoardGroup[], id: string, target: string, after: boolean) {
  if (id === target || !groups.some(group => group.id === id)) return;
  const ids = groups.map(group => group.id).filter(key => key !== id);
  const index = ids.indexOf(target);
  if (index === -1) return;
  ids.splice(index + Number(after), 0, id);
  return ids.some((key, i) => key !== groups[i].id) ? ids : undefined;
}

export function groupValue(field: Field, id: string, previous?: Value, source?: string): Value {
  if (id === "") return null;
  if (field.kind === "checkbox") return id === "true";
  if (field.kind === "rating") return Number(id);
  if (field.kind === "multi_select" || field.kind === "person") {
    const keep = Array.isArray(previous) ? previous.filter(key => key !== source) : [];
    return [...new Set([...keep, id])];
  }
  return id;
}
