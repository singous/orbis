import { expect, it } from "vitest";
import { boardGroups, canGroup, groupBy, groupKeys, groupValue, moveGroup } from "./grouping";
import { newField, newView, type Sheet } from "./model";
import { removeFieldDefinition, updateFieldDefinition } from "./definition";

const field = newField("multi_select");
const [a, b, c] = field.options.map(option => option.id);
const board = newView({ definition: { fields: [field] } } as Sheet, "kanban");

it("offers finite choices and limits multi-value grouping to boards", () => {
  for (const kind of ["person", "select", "multi_select", "created_by", "updated_by", "checkbox", "rating"] as const)
    expect(canGroup(kind, "kanban")).toBe(true);
  for (const kind of ["text", "number", "attachment", "datetime", "email", "url"] as const)
    expect(canGroup(kind, "kanban")).toBe(false);
  expect(board.group_field_id).toBe(field.id);
  expect(canGroup("multi_select", "grid")).toBe(false);
});

it("round-trips multi-membership, zero, false and empty group keys", () => {
  for (const kind of ["person", "multi_select"] as const) {
    expect(groupValue(newField(kind), c, [a, b], a)).toEqual([b, c]);
    expect(groupValue(newField(kind), b, [a, b], a)).toEqual([b]);
    expect(groupValue(newField(kind), b)).toEqual([b]);
    expect(groupValue(newField(kind), "", [a, b], b)).toBeNull();
  }
  expect(groupKeys([])).toEqual([""]);
  expect(groupKeys(["a", "b"])).toEqual(["a", "b"]);
  expect(groupKeys(false)).toEqual(["false"]);
  expect(groupValue(newField("checkbox"), "false")).toBe(false);
  expect(groupValue(newField("rating"), "0")).toBe(0);
  expect(groupKeys(0)).toEqual(["0"]);
  expect(groupValue(field, "")).toBeNull();
});

it("persists the ungrouped column and only mutates the target view's order", () => {
  const original = boardGroups(board, field);
  const order = moveGroup(original, "", a, false);
  expect(order).toEqual(["", a, b, c]);
  const moved = { ...board, group_order: order };
  expect(boardGroups(moved, field).map(g => g.id)).toEqual(order);
  expect(boardGroups(board, field).map(g => g.id)).toEqual([a, b, c, ""]);
  expect(moveGroup(original, a, b, true)).toEqual([b, a, c, ""]);
  expect(moveGroup(original, b, c, false)).toBeUndefined();
  expect(groupBy(moved, "other").group_order).toBeUndefined();
  const def = { views: [moved], fields: [field] };
  expect(updateFieldDefinition(def, { ...field, options: field.options.slice(1) }).views[0].group_order).toEqual(["", b, c]);
  expect(removeFieldDefinition(def, field.id).views[0].group_order).toBeUndefined();
});
