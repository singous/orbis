import { QueryClient } from "@tanstack/react-query";
import { expect, it } from "vitest";
import type { RecordPage } from "./api";
import { newField, newView, type Row, type Sheet } from "./model";
import { applyReceipt, queryVersion, refreshExpandedViews, shareColumn, shareGrid } from "./sheet-cache";

const scope = ["sheets", "workspace", "sheet"] as const;
const title = { ...newField(), id: "title" };
const status = { ...newField("select"), id: "status" };
const notes = { ...newField(), id: "notes" };
const fields = [title, status, notes];
const view = { ...newView({ definition: { fields } } as Sheet, "grid"), id: "grid" };
const board = { ...view, kind: "kanban" as const, id: "board", group_field_id: "status" };
const sheet = {
  id: "sheet", schema_version: 1, order_revision: 0,
  definition: { fields, views: [view, board] },
} as Sheet;
const row = (id: string, lane = "a", version = 1): Row => ({
  id, version, position: 1, values: { title: "initial", status: lane, notes: "" },
  created_at_ms: 1, updated_at_ms: 1, created_by: null, updated_by: null,
});
const page = (...items: Row[]): RecordPage => ({ items, duplicate_ids: {}, next_cursor: "", previous_cursor: "", schema_version: 1 });
const gridKey = [...scope, "records", view.id, queryVersion(sheet, view), 0, ""];
const boardKey = (lane: string) => [...scope, "board", board.id, queryVersion(sheet, board), 0, "", lane, ""];
const boardStats = [...scope, "stats", board.id, queryVersion(sheet, board), 0, ""];
const gridStats = [...scope, "stats", view.id, queryVersion(sheet, view), 0, ""];
const grid = {
  pageParams: [{ cursor: "", offset: 0 }, { cursor: "next", offset: 1 }],
  pages: [page(row("1")), page(row("2", "b"))],
};

function fixture() {
  const client = new QueryClient();
  client.setQueryData([...scope, "meta"], sheet);
  client.setQueryData(gridKey, grid);
  client.setQueryData(boardKey("a"), page(row("1")));
  client.setQueryData(boardKey("b"), page(row("2", "b")));
  client.setQueryData(boardKey("c"), page(row("3", "c")));
  client.setQueryData(boardStats, { total: 3 });
  client.setQueryData(gridStats, { total: 3 });
  return client;
}

it("merges ordinary edits into grids, boards and open details without invalidating them", () => {
  const client = fixture();
  const detail = [...scope, "detail", "1", 1];
  client.setQueryData(detail, row("1"));
  const saved = { ...row("1", "a", 2), values: { ...row("1").values, notes: "edited" } };
  applyReceipt(client, scope,
    { operation_id: "op", schema_version: 1, records: [{ id: "1", version: 1, values: { notes: "edited" } }] },
    { data_revision: 2, order_revision: 0, records: [saved], deleted: [] });
  expect(client.getQueryData<typeof grid>(gridKey)?.pages[0].items[0]).toEqual(saved);
  expect(client.getQueryData<typeof grid>(gridKey)?.pages[1]).toBe(grid.pages[1]);
  expect(client.getQueryData<RecordPage>(boardKey("a"))?.items[0]).toEqual(saved);
  expect(client.getQueryData(detail)).toEqual(saved);
  expect(client.getQueryCache().findAll().some(q => q.state.isInvalidated)).toBe(false);
  client.clear();
});

it("invalidates the two affected board groups, their counts and matching searches only", () => {
  const client = fixture();
  const search = [...gridKey.slice(0, -1), "abc"];
  client.setQueryData(search, grid);
  applyReceipt(client, scope,
    { operation_id: "move", schema_version: 1, records: [{ id: "1", version: 1, values: { status: "b" } }] },
    { data_revision: 3, order_revision: 0, records: [row("1", "b", 2)], deleted: [] });
  for (const key of [boardKey("a"), boardKey("b"), search, boardStats])
    expect(client.getQueryState(key)?.isInvalidated).toBe(true);
  for (const key of [gridKey, gridStats, boardKey("c")])
    expect(client.getQueryState(key)?.isInvalidated).toBe(false);
  client.clear();
});

it("shares the ordered window across layout changes and refills only newly exposed fields", () => {
  const client = fixture();
  const hidden = { ...view, widths: { title: 340 }, row_height: 96, field_ids: ["notes", "title"] };
  const after = { ...sheet, definition: { fields, views: [hidden, board] } };
  expect(queryVersion(sheet, view)).toBe(queryVersion(after, hidden));
  expect(queryVersion(sheet, view)).not.toBe(queryVersion(sheet, { ...view, sorts: [{ field_id: "title", descending: false }] }));
  refreshExpandedViews(client, scope, sheet, after);
  expect(client.getQueryState(gridKey)?.isInvalidated).toBe(false);
  refreshExpandedViews(client, scope, after, sheet);
  expect(client.getQueryState(gridKey)?.isInvalidated).toBe(true);
  expect(client.getQueryState(boardKey("a"))?.isInvalidated).toBe(false);
  client.clear();
});

it("does not let slow reads replace a newer row version or resurrect rows outside the window", () => {
  const newer = row("1", "a", 4);
  const previous = page(newer, row("other"));
  expect(shareColumn(previous, grid.pages[0]).items).toEqual([newer]);
  expect(shareGrid({ ...grid, pages: [previous] }, grid).pages[0].items).toEqual([newer]);
});

it("retains an acknowledged cross-page move using only current-revision anchors", () => {
  const client = fixture();
  client.setQueryData(gridKey, {
    ...grid, pages: [{ ...grid.pages[0], next_cursor: "old-next" }, { ...grid.pages[1], previous_cursor: "old-previous" }],
  });
  applyReceipt(client, scope,
    { operation_id: "move", schema_version: 1, records: [{ id: "2", version: 1, before_id: "1" }] },
    { data_revision: 3, order_revision: 1, records: [row("2", "b", 2)], deleted: [] });
  const moved = client.getQueryData<typeof grid>([...gridKey.slice(0, 6), 1, ""]);
  expect(moved?.pages[0]).toMatchObject({ items: [{ id: "2" }], next_cursor: "", after: { side: "after", id: "2", revision: 1 } });
  expect(moved?.pages[1]).toMatchObject({ items: [{ id: "1" }], previous_cursor: "", before: { side: "before", id: "1", revision: 1 } });
  expect(moved?.pageParams[1]).toMatchObject({ offset: 1, cursor: "", anchor: { id: "1", side: "at", revision: 1 } });
  client.clear();
});
