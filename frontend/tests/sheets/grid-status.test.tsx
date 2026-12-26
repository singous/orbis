import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { SheetGrid } from "../../src/features/sheets/SheetGrid";
import { newField, newView, type Changes, type Row, type Sheet } from "../../src/features/sheets/model";
import { useSheet } from "../../src/features/sheets/use-sheet";

vi.mock("../../src/shared/auth/use-auth-request", () => ({
  useAuthRequest: () => ({ workspaceId: "space", accessToken: "token" }),
  useOptionalAuthRequest: () => null,
}));
vi.mock("../../src/features/sheets/api", () => ({ sheetAPI: () => api }));
vi.mock("@tanstack/react-virtual", () => ({
  useVirtualizer: ({ count, estimateSize }: { count: number; estimateSize: (i: number) => number }) => ({
    getVirtualItems: () => Array.from({ length: count }, (_, index) => ({
      index, key: index, start: index * estimateSize(index), size: estimateSize(index),
    })),
    getTotalSize: () => count * 40, measure() {}, scrollToIndex() {},
  }),
}));

const field = { ...newField("select"), name: "任务状态" };
const [todo, doing, done] = field.options;
const fields = [field];
const view = newView({ definition: { fields } } as Sheet, "grid");
const sheet = {
  id: "test", workspace_id: "space", schema_version: 1, data_revision: 1, version: 1,
  definition: { fields, views: [view] },
};
const rows: Row[] = [todo.id, doing.id, todo.id, null].map((value, i) => ({
  id: "record-" + i, position: i, version: 1, values: { [field.id]: value },
  created_by: null, updated_by: null, created_at_ms: 1, updated_at_ms: 1,
}));
const receipts: Array<() => void> = [];
const api = {
  get: async () => sheet,
  records: vi.fn(async () => ({ schema_version: 1, items: rows, next_cursor: "", previous_cursor: "", duplicate_ids: {} })),
  stats: async () => ({ total: rows.length, groups: [] }),
  change: vi.fn((_id: string, request: Changes) => new Promise(resolve => {
    const patch = request.records[0];
    const row = rows.find(r => r.id === patch.id)!;
    const revision = 2 + receipts.length;
    receipts.push(() => resolve({
      data_revision: revision, order_revision: 0, deleted: [],
      records: [{ ...row, version: row.version + 1, values: { ...row.values, ...patch.values } }],
    }));
  })),
};

function RealGrid() {
  const controller = useSheet(sheet.id, view.id, "");
  return <div className="sheet-workspace">
    <SheetGrid rows={controller.rows} fields={fields} view={view} auth={controller.auth}
      confirmedRows={controller.confirmedRows} draftKey={controller.draftKey} discardVersion={0}
      busy={controller.busy} hasPending={controller.hasPending} onChange={controller.change}
      readOnly={false} rowOffset={0} hasMore={false} loading={false} onMore={async () => {}}
      onFieldMenu={() => {}} onNewField={() => {}} onWidth={() => {}} onCreateOption={async () => ""}
      onDraftChange={() => {}} onAdd={() => {}} onInspect={() => {}} onError={cause => { throw cause; }} />
  </div>;
}

afterEach(() => {
  cleanup();
  sessionStorage.clear();
  receipts.length = 0;
  vi.clearAllMocks();
});

it("double-clicking an existing status changes only the clicked record, including out-of-order replies", async () => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const user = userEvent.setup();
  const ui = render(<QueryClientProvider client={client}><RealGrid /></QueryClientProvider>);
  const cells = () => Array.from(ui.container.querySelectorAll<HTMLElement>(".sheet-cell"));
  const statuses = () => cells().map(cell => cell.textContent);
  async function pick(index: number, label: string) {
    await user.dblClick(cells()[index]);
    const list = await screen.findByRole("listbox");
    await user.click(within(list).getByText(label));
    await waitFor(() => expect(screen.queryByRole("listbox")).toBeNull());
  }
  await waitFor(() => expect(statuses()).toEqual([todo.label, doing.label, todo.label, ""]));
  await pick(0, done.label);
  expect(statuses()).toEqual([done.label, doing.label, todo.label, ""]);
  await pick(1, todo.label);
  expect(statuses()).toEqual([done.label, todo.label, todo.label, ""]);
  expect(api.change.mock.calls.map(([, request]) => request.records)).toEqual([
    [{ id: rows[0].id, version: 1, values: { [field.id]: done.id } }],
    [{ id: rows[1].id, version: 1, values: { [field.id]: todo.id } }],
  ]);
  for (const release of [...receipts].reverse()) {
    await act(async () => { release(); });
    expect(statuses()).toEqual([done.label, todo.label, todo.label, ""]);
  }
  expect(api.records).toHaveBeenCalledTimes(1);
  ui.unmount();
  client.clear();
});

it("keeps the keyboard outline on the active cell and the field action on the pinned edge", async () => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const user = userEvent.setup();
  const gridStyles = readFileSync("src/features/sheets/grid.css", "utf8");
  const ui = render(<QueryClientProvider client={client}>
    <style>{gridStyles}</style><RealGrid />
  </QueryClientProvider>);
  const grid = screen.getByRole("grid");
  await user.click(await screen.findByText(doing.label));
  await user.keyboard("{ArrowDown}");
  expect(grid).toHaveFocus();
  expect(grid.matches(":focus-visible")).toBe(true);
  expect(getComputedStyle(grid).outline).toBe("none");
  const active = document.getElementById(grid.getAttribute("aria-activedescendant")!);
  expect(active).toHaveClass("active");
  expect(getComputedStyle(active!).boxShadow).toContain("--sheet-active-border");
  const corner = screen.getByRole("columnheader", { name: "记录选择" });
  expect(getComputedStyle(corner).borderBottomWidth).not.toBe("1px");
  const actions = screen.getByRole("columnheader", { name: "字段操作" });
  expect(getComputedStyle(actions).position).toBe("sticky");
  expect(getComputedStyle(actions).insetInlineEnd).toMatch(/^0(px)?$/);
  ui.unmount();
  client.clear();
});
