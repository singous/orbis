import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { SheetBoard } from "../../src/features/sheets/SheetBoard";
import { newField, newView, type Row, type Sheet } from "../../src/features/sheets/model";
import type { SheetController } from "../../src/features/sheets/use-sheet";

const query = vi.hoisted(() => ({ rows: [] as Row[] }));
vi.mock("@tanstack/react-query", () => ({ useQuery: () => ({ data: { items: query.rows, next_cursor: "" }, error: null, isFetching: false }) }));
vi.mock("@tanstack/react-virtual", () => ({ useVirtualizer: (options: { count: number }) => ({ getTotalSize: () => options.count * 200, getVirtualItems: () => Array.from({ length: options.count }, (_, index) => ({ index, key: index, start: index * 200 })), measureElement: () => {} }) }));
const name = { ...newField("text"), id: "name", name: "名称" };
const flag = { ...newField("checkbox"), id: "flag", name: "已完成" };
const group = { ...newField("select"), id: "group", name: "状态", options: [] };
const progress = { ...newField("progress"), id: "progress", name: "进度" };
const rating = { ...newField("rating"), id: "rating", name: "评分" };
const hours = { ...newField("number"), id: "hours", name: "工时" };
const row: Row = { id: "row", version: 2, position: 0, values: { name: "记录正文", flag: false, progress: 32, rating: 3, hours: 1.5 }, created_at_ms: 1, updated_at_ms: 1, created_by: null, updated_by: null };
const view = { ...newView({ definition: { fields: [name, flag, progress, rating, hours] } } as Sheet, "kanban"), group_field_id: group.id };
beforeEach(() => { query.rows = [row]; vi.stubGlobal("IntersectionObserver", undefined); Object.defineProperty(HTMLElement.prototype, "scrollTo", { configurable: true, value: vi.fn() }); });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });
function mount(readOnly = false) {
  const change = vi.fn().mockResolvedValue({ records: [{ ...row, version: 3 }] });
  const onRecord = vi.fn();
  const controller = { overlay: (row: Row) => row, auth: { accessToken: "a", refreshToken: null, workspaceId: "workspace", onTokenRefresh: () => {}, onUnauthorized: () => {} }, view, busy: false, search: "", api: { records: vi.fn() }, meta: { data: { id: "sheet", version: 1 } }, stats: { data: { groups: [] } }, change } as unknown as SheetController;
  render(<SheetBoard controller={controller} fields={[name, flag, progress, rating, hours, group]} readOnly={readOnly} onRecord={onRecord} />);
  return { change, onRecord };
}
it("opens, cancels and saves a card field using keyboard without opening record details", async () => {
  const { change, onRecord } = mount();
  const user = userEvent.setup();
  const edit = screen.getByRole("button", { name: "编辑名称" });
  act(() => edit.focus());
  await user.keyboard("{Enter}");
  const input = screen.getByRole("textbox", { name: "名称" });
  expect(input).toHaveFocus();
  await user.keyboard("{Escape}");
  await waitFor(() => expect(screen.getByRole("button", { name: "编辑名称" })).toHaveFocus());
  expect(onRecord).not.toHaveBeenCalled();
  await user.keyboard("{Enter}");
  fireEvent.change(screen.getByRole("textbox", { name: "名称" }), { target: { value: "键盘修改" } });
  await user.keyboard("{Enter}");
  await waitFor(() => expect(change).toHaveBeenCalledWith([{ id: row.id, version: row.version, values: { name: "键盘修改" } }]));
  expect(onRecord).not.toHaveBeenCalled();
  const details = screen.getByRole("button", { name: "查看记录详情" });
  act(() => details.focus());
  await user.keyboard(" ");
  expect(onRecord).toHaveBeenCalledWith(expect.objectContaining({ row, trigger: details }));
  expect(document.querySelector("button button")).toBeNull();
  expect(edit.closest('[role="button"]')).toBeNull();
});
it("toggles checkbox fields by keyboard and keeps read-only cards limited to details", async () => {
  const { change, onRecord } = mount();
  const user = userEvent.setup();
  act(() => screen.getByRole("checkbox", { name: "切换已完成" }).focus());
  await user.keyboard(" ");
  expect(change).toHaveBeenCalledWith([{ id: row.id, version: row.version, values: { flag: true } }]);
  expect(onRecord).not.toHaveBeenCalled();
  cleanup();
  const readonly = mount(true);
  expect(screen.queryByRole("button", { name: "编辑名称" })).not.toBeInTheDocument();
  expect(screen.queryByRole("slider")).not.toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "4 星" })).not.toBeInTheDocument();
  expect(screen.getByRole("progressbar", { name: "进度" })).toHaveAttribute("aria-valuenow", "32");
  expect(screen.queryByRole("checkbox", { name: "切换已完成" })).not.toBeInTheDocument();
  await user.click(screen.getByRole("button", { name: "查看记录详情" }));
  expect(readonly.onRecord).toHaveBeenCalledWith(expect.objectContaining({ row, trigger: screen.getByRole("button", { name: "查看记录详情" }) }));
  expect(readonly.change).not.toHaveBeenCalled();
});

it("rates directly with pointer or keyboard and can clear the current rating", async () => {
  const { change, onRecord } = mount();
  const user = userEvent.setup();
  const star = screen.getByRole("button", { name: "3 星" });
  act(() => star.focus());
  await user.keyboard("{ArrowRight}");
  expect(screen.getByRole("button", { name: "4 星" })).toHaveFocus();
  expect(change).not.toHaveBeenCalled();
  await user.keyboard("{Enter}");
  expect(change).toHaveBeenCalledExactlyOnceWith([{ id: row.id, version: 2, values: { rating: 4 } }]);
  await user.click(star);
  expect(change).toHaveBeenLastCalledWith([{ id: row.id, version: 2, values: { rating: null } }]);
  expect(screen.queryByRole("textbox")).toBeNull();
  expect(onRecord).not.toHaveBeenCalled();
});

it("keeps keyboard progress edits in the control and never opens the record", async () => {
  const { change, onRecord } = mount();
  const user = userEvent.setup();
  const slider = screen.getByRole("slider", { name: "进度" });
  act(() => slider.focus());
  await user.keyboard("{ArrowRight}");
  expect(change).toHaveBeenCalledExactlyOnceWith([{ id: row.id, version: 2, values: { progress: 33 } }]);
  expect(slider).toHaveFocus();
  expect(screen.queryByRole("textbox")).not.toBeInTheDocument();
  expect(onRecord).not.toHaveBeenCalled();
});

it("steps a decimal number without committing on pointer down and skips unchanged saves", async () => {
  const { change, onRecord } = mount();
  const user = userEvent.setup();
  await user.click(screen.getByRole("button", { name: "编辑工时" }));
  const input = screen.getByRole("spinbutton", { name: "工时" });
  await user.click(screen.getByRole("button", { name: "增加工时" }));
  expect(input).toHaveFocus();
  expect(input).toHaveValue(2.5);
  expect(change).not.toHaveBeenCalled();
  await user.keyboard("{Enter}");
  expect(change).toHaveBeenCalledExactlyOnceWith([{ id: row.id, version: 2, values: { hours: 2.5 } }]);
  await user.click(screen.getByRole("button", { name: "编辑工时" }));
  await user.keyboard("{ArrowUp}{ArrowDown}{Enter}");
  expect(change).toHaveBeenCalledTimes(1);
  expect(onRecord).not.toHaveBeenCalled();
});

it("omits the lane field before the card limit, restores it after regrouping and keeps it in details", async () => {
  const user = userEvent.setup();
  const onRecord = vi.fn();
  const fields = [group, name, flag, progress, rating, hours];
  const card = { ...row, values: { ...row.values, group: null } };
  query.rows = [card];
  const renderBoard = (key: string) => {
    const controller = { overlay: (r: Row) => r, auth: { workspaceId: "workspace" }, busy: false, search: "",
      view: { ...view, field_ids: fields.map(f => f.id), group_field_id: key }, api: { records: vi.fn() },
      meta: { data: { id: "sheet", version: 1 } }, stats: { data: { groups: [] } }, change: vi.fn(),
    } as unknown as SheetController;
    return <SheetBoard controller={controller} fields={fields} readOnly onRecord={onRecord} />;
  };
  const board = render(renderBoard("group"));
  const article = screen.getByRole("article");
  expect(article.querySelectorAll(".sheet-card-field")).toHaveLength(5);
  expect(article).not.toHaveTextContent("状态：");
  expect(article).toHaveTextContent("工时：");
  expect(article.querySelector(".sheet-card-title")).toHaveTextContent("记录正文");
  await user.click(screen.getByRole("button", { name: "查看记录详情" }));
  expect(onRecord).toHaveBeenCalledWith(expect.objectContaining({ row: card }));
  board.rerender(renderBoard("flag"));
  expect(document.querySelector(".sheet-board-card")).not.toHaveTextContent("已完成：");
  expect(document.querySelector(".sheet-board-card")).toHaveTextContent("名称：");
  expect(screen.queryByRole("button", { name: /列排序/ })).toBeNull();
});
