import { describe, expect, it } from "vitest";
import { gridRows } from "./grid-rows";
import type { Field, Row } from "./model";

const status: Field = {
  id: "status", name: "状态", kind: "select", default: null,
  options: [
    { id: "a", label: "待办", color: "pink" },
    { id: "b", label: "进行中", color: "amber" },
    { id: "c", label: "完成", color: "green" },
  ],
};
const source: Row[] = ["a", "a", "b", null].map((value, position) => ({
  id: String(position), version: 1, position, values: { status: value },
  created_at_ms: 0, updated_at_ms: 0, created_by: null, updated_by: null,
}));
const options = {
  source, groupField: status, rowHeight: 40, rowOffset: 0, collapsed: new Set<string>(),
  includeEmpty: true, editable: true,
};

describe("sheet layout and selection coordinates", () => {
  it("keeps the original order and absolute numbering in an ungrouped page", () => {
    const layout = gridRows({ ...options, groupField: undefined, rowOffset: 100 });
    expect(layout.rows).toEqual(source);
    expect(layout.slots).toEqual([0, 1, 2, 3]);
    expect(layout.items[0]).toMatchObject({ number: 101, height: 40 });
  });
  it("omits collapsed records from selection while keeping the header and empty groups", () => {
    const layout = gridRows({ ...options, collapsed: new Set(["a"]) });
    expect(layout.items.map(item => item.key)).toEqual([
      "heading:a", "heading:b", "2", "add:b", "heading:", "3", "add:", "heading:c", "add:c",
    ]);
    expect(layout.rows).toEqual(source.slice(2));
    expect(layout.items[layout.slots[0]]).toMatchObject({ index: 0, sourceIndex: 2, number: 1 });
    expect(layout.items[layout.slots[1]]).toMatchObject({ index: 1, sourceIndex: 3, number: 1 });
  });
  it("uses server totals on partial pages and leaves out inserts in read-only mode", () => {
    const { items, slots } = gridRows({ ...options, editable: false, includeEmpty: false,
      counts: [{ value: "a", count: 203 }, { value: "c", count: 40 }] });
    expect(items[0]).toMatchObject({ group: { id: "a", count: 203 } });
    expect(items.filter(item => item.kind === "heading")).toHaveLength(3);
    expect(items.some(item => item.kind === "add")).toBe(false);
    expect(slots).toEqual([1, 2, 4, 6]);
  });
});
