import { expect, it } from "vitest";
import { cellRange } from "./cell-range";
import { copyRecordCells, pasteRecordCells } from "./record-actions";
import { newField, type Row } from "./model";

const fields = ["a", "b", "c", "d"].map(id => ({ ...newField(), id }));
const rows: Row[] = [1, 2, 3, 4].map(n => ({
  id: "r" + n, position: n, version: n, created_at_ms: 0, updated_at_ms: 0, created_by: null, updated_by: null,
  values: Object.fromEntries(fields.map(f => [f.id, f.id + n])),
}));

it("copies reverse rectangles in screen order and pastes at the top left", () => {
  const reversed = cellRange({ row: 2, col: 2 }, { row: 1, col: 1 }, [])!;
  const forward = cellRange({ row: 1, col: 1 }, { row: 2, col: 2 }, [])!;
  expect(copyRecordCells(rows, fields, reversed)).toBe("b2\tc2\nb3\tc3");
  expect(copyRecordCells(rows, fields, forward)).toBe(copyRecordCells(rows, fields, reversed));
  expect(pasteRecordCells("A\tB\nC\tD", rows, fields, forward)).toEqual([
    { id: "r2", version: 2, values: { b: "A", c: "B" } },
    { id: "r3", version: 3, values: { b: "C", c: "D" } },
  ]);
  expect(() => pasteRecordCells("A\tB", rows, fields, forward)).toThrow("选区");
});

it("fills only selected cells and counts overlapping additions once", () => {
  const range = cellRange({ row: 1, col: 1 }, { row: 2, col: 2 },
    [{ row: 1, col: 2 }, { row: 0, col: 3 }, { row: 0, col: 3 }])!;
  expect(range.count).toBe(5);
  expect(range.points()).toHaveLength(5);
  expect(pasteRecordCells("X", rows, fields, range)).toEqual([
    { id: "r1", version: 1, values: { d: "X" } },
    { id: "r2", version: 2, values: { b: "X", c: "X" } },
    { id: "r3", version: 3, values: { b: "X", c: "X" } },
  ]);
});
