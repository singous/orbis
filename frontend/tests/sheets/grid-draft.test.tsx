import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AuthRequestOptions } from "../../src/shared/auth/use-auth-request";
import { SheetGrid } from "../../src/features/sheets/SheetGrid";
import { readCellDraft } from "../../src/features/sheets/cell-draft";
import { newField, newView, type Field, type Row, type Sheet, type Value } from "../../src/features/sheets/model";

vi.mock("@tanstack/react-virtual", () => ({ useVirtualizer: (options: { count: number; estimateSize: (i: number) => number }) => ({
  getVirtualItems: () => Array.from({ length: options.count }, (_, index) => ({ index, key: index, start: index * options.estimateSize(index), size: options.estimateSize(index), end: (index + 1) * options.estimateSize(index) })),
  getTotalSize: () => options.count * options.estimateSize(0), measure: () => {}, scrollToIndex: () => {}, scrollToOffset: () => {},
}) }));
type EditorEvents = {
  value: Value; onChange: (value: Value) => void;
  onCommit: (value?: Value) => Promise<boolean>; onCancel: () => void;
};
const editor = vi.hoisted(() => ({ current: null as EditorEvents | null }));
vi.mock("../../src/features/sheets/CellEditor", () => ({
  CellEditor: (props: EditorEvents) => {
    editor.current = props;
    return <input aria-label="编辑草稿" value={String(props.value ?? "")}
      onChange={event => props.onChange(event.target.value)} />;
  },
}));
const field = { ...newField("text"), id: "field", name: "内容" };
const row: Row = { id: "row", version: 1, position: 0, values: { field: "已保存内容" }, created_at_ms: 1, updated_at_ms: 1, created_by: null, updated_by: null };
const auth: AuthRequestOptions = { accessToken: "a", refreshToken: null, onTokenRefresh: () => {}, onUnauthorized: () => {} };
beforeEach(() => sessionStorage.clear());
afterEach(cleanup);
function mount(readOnly = false, fields: Field[] = [field], rows: Row[] = [row]) {
  const view = newView({ definition: { fields } } as Sheet, "grid");
  const onChange = vi.fn().mockResolvedValue({ records: [] });
  const onError = vi.fn();
  const onWidth = vi.fn();
  render(<SheetGrid rows={rows} confirmedRows={[]} draftKey="grid-draft" discardVersion={0} rowOffset={0} fields={fields} view={view} readOnly={readOnly} busy={false} hasPending={false} auth={auth} onChange={onChange} onFieldMenu={() => {}} onNewField={() => {}} onWidth={onWidth} onCreateOption={async () => ""} onInspect={() => {}} onDraftChange={() => {}} onAdd={() => {}} hasMore={false} loading={false} onMore={async () => {}} onError={onError} />);
  return { onChange, onError, onWidth };
}
function dataCell() {
  const cells = screen.getAllByRole("gridcell").filter(cell => cell.matches(".sheet-cell"));
  expect(cells).toHaveLength(1);
  return cells[0];
}
describe("sheet grid editing safety", () => {
  it("selects on one click and edits on a double click", async () => {
    const user = userEvent.setup();
    const { onChange } = mount();
    const cell = dataCell();
    await user.click(cell);
    expect(cell).toHaveAttribute("aria-selected", "true");
    expect(screen.queryByRole("textbox", { name: "编辑草稿" })).not.toBeInTheDocument();
    expect(onChange).not.toHaveBeenCalled();
    await user.dblClick(cell);
    expect(screen.getByRole("textbox", { name: "编辑草稿" })).toHaveValue("已保存内容");
  });
  it("commits the current draft but only selects the next clicked cell", async () => {
    const user = userEvent.setup();
    const { onChange } = mount(false, [field], [row, { ...row, id: "next" }]);
    const cells = screen.getAllByRole("gridcell").filter(cell => cell.matches(".sheet-cell"));
    expect(cells).toHaveLength(2);
    await user.dblClick(cells[0]);
    fireEvent.change(screen.getByRole("textbox", { name: "编辑草稿" }), { target: { value: "新内容" } });
    await user.click(cells[1]);
    expect(onChange).toHaveBeenCalledExactlyOnceWith([{ id: row.id, version: row.version, values: { field: "新内容" } }]);
    expect(cells[1]).toHaveAttribute("aria-selected", "true");
    expect(screen.queryByRole("textbox", { name: "编辑草稿" })).not.toBeInTheDocument();
  });
  it("does not toggle checkbox values on a single click", async () => {
    const user = userEvent.setup();
    const { onChange } = mount(false, [{ ...field, kind: "checkbox" }], [{ ...row, values: { field: false } }]);
    const cell = dataCell();
    await user.click(screen.getByRole("checkbox", { name: "内容" }));
    expect(cell).toHaveAttribute("aria-selected", "true");
    expect(onChange).not.toHaveBeenCalled();
    await user.dblClick(cell);
    expect(onChange).toHaveBeenCalledExactlyOnceWith([{ id: row.id, version: row.version, values: { field: true } }]);
  });
  it("does not enter editing on a read-only grid", async () => {
    const user = userEvent.setup();
    const { onChange } = mount(true);
    await user.dblClick(dataCell());
    expect(screen.queryByRole("textbox", { name: "编辑草稿" })).not.toBeInTheDocument();
    expect(onChange).not.toHaveBeenCalled();
  });
  it.each(['"unterminated\n', 'first\toutside'])('preserves an unsaved draft when multiline paste is invalid: %s', clipboard => {
    const { onChange, onError } = mount();
    fireEvent.doubleClick(dataCell());
    fireEvent.change(screen.getByRole("textbox", { name: "编辑草稿" }), { target: { value: "不能丢失的草稿" } });
    fireEvent.paste(screen.getByRole("grid"), { clipboardData: { getData: () => clipboard } });
    expect(onError).toHaveBeenCalled();
    expect(onChange).not.toHaveBeenCalled();
    expect(screen.getByRole("textbox", { name: "编辑草稿" })).toHaveValue("不能丢失的草稿");
    expect(readCellDraft("grid-draft:cell")?.value).toBe("不能丢失的草稿");
  });
  it("does not mutate read-only column widths using the keyboard", () => {
    const { onWidth } = mount(true);
    fireEvent.keyDown(screen.getByRole("separator", { name: "调整内容列宽" }), { key: "ArrowRight" });
    expect(onWidth).not.toHaveBeenCalled();
  });
});

it.each(["rating", "progress", "person", "select", "multi_select", "attachment", "image", "datetime"] as const)(
  "does not persist a typed character as the value of a %s picker",
  async kind => {
    const typed = { ...newField(kind), id: "field" };
    const { onChange } = mount(false, [typed], [{ ...row, values: {} }]);
    const user = userEvent.setup();
    await user.click(dataCell());
    await user.keyboard("9");
    expect(screen.getByRole("textbox", { name: "编辑草稿" })).toHaveValue("");
    expect(readCellDraft("grid-draft:cell")).toBeNull();
    expect(onChange).not.toHaveBeenCalled();
  },
);

it("toggles a checkbox with F2, ignoring printable characters instead of persisting text", async () => {
  const bool = { ...newField("checkbox"), id: "field" };
  const { onChange } = mount(false, [bool], [{ ...row, values: { field: false } }]);
  const user = userEvent.setup();
  await user.click(dataCell());
  await user.keyboard("9");
  expect(screen.queryByRole("textbox", { name: "编辑草稿" })).toBeNull();
  expect(onChange).not.toHaveBeenCalled();
  await user.keyboard("{F2}");
  expect(onChange).toHaveBeenCalledExactlyOnceWith([{ id: row.id, version: 1, values: { field: true } }]);
});

describe("grid focus and selection boundaries", () => {
  it("keeps resizing, typing, Tab and Delete on the separator out of the cell editor", async () => {
    const { onWidth, onChange } = mount(false, [field, { ...field, id: "other", name: "其他" }]);
    const original = screen.getByText("已保存内容").closest('[role="gridcell"]')!;
    await userEvent.click(original);
    const handle = screen.getByRole("separator", { name: "调整内容列宽" });
    handle.focus();
    fireEvent.keyDown(handle, { key: "Delete" });
    expect(onChange).not.toHaveBeenCalled();
    fireEvent.keyDown(handle, { key: "ArrowRight" });
    expect(onWidth).toHaveBeenCalledWith(field.id, 190);
    expect(handle).toHaveFocus();
    expect(original).toHaveAttribute("aria-selected", "true");
    expect(fireEvent.keyDown(handle, { key: "Tab" })).toBe(true);
    fireEvent.keyDown(handle, { key: "a" });
    expect(screen.queryByRole("textbox", { name: "编辑草稿" })).not.toBeInTheDocument();
    fireEvent.paste(handle, { clipboardData: { getData: () => "无关文本" } });
    expect(onChange).not.toHaveBeenCalled();
  });

  it("never restores a stale cell selection when checked records are cleared", async () => {
    const user = userEvent.setup();
    const { onChange } = mount(false, [field], [row, { ...row, id: "next" }]);
    const grid = screen.getByRole("grid");
    const [first] = grid.querySelectorAll(".sheet-cell");
    await user.click(first);
    expect(grid.getAttribute("aria-activedescendant")).toBe(first.id);
    const all = screen.getByRole("checkbox", { name: "选择当前已加载记录" });
    const second = screen.getByRole("checkbox", { name: "选择记录 2" });
    await user.click(second);
    expect(all).toHaveAttribute("aria-checked", "mixed");
    expect(grid).not.toHaveAttribute("aria-activedescendant");
    await user.click(second);
    expect(first).toHaveAttribute("aria-selected", "false");
    expect(all).not.toBeChecked();
    fireEvent.keyDown(grid, { key: "Backspace" });
    expect(onChange).not.toHaveBeenCalled();
  });

  it("releases range dragging on pointer cancellation and does not select a later hover", async () => {
    mount(false, [field], [row, { ...row, id: "next" }]);
    const [first, second] = screen.getByRole("grid").querySelectorAll(".sheet-cell");
    fireEvent.pointerDown(first, { button: 0, pointerId: 4 });
    fireEvent.pointerCancel(first, { pointerId: 4 });
    fireEvent.pointerOver(second, { pointerId: 4 });
    expect(first).toHaveClass("active");
    expect(second).not.toHaveClass("active");
  });

  it("keeps the add-field action outside virtualized headings and omits it for read-only views", () => {
    mount();
    const button = screen.getByRole("button", { name: "添加字段" });
    expect(button.parentElement).toHaveClass("sheet-column-actions");
    expect(button.style.left).toBe("");
    cleanup();
    mount(true);
    expect(screen.queryByRole("button", { name: "添加字段" })).toBeNull();
    expect(screen.getByRole("columnheader", { name: "记录选择" }).closest("[role=row]")).toHaveStyle({ width: "260px" });
  });
});


it("ignores delayed status callbacks once a different row owns the editor", async () => {
  const status = { ...newField("select"), id: "status" };
  const [first, second] = status.options;
  const { onChange } = mount(false, [status], [row, { ...row, id: "next" }]);
  const cells = screen.getByRole("grid").querySelectorAll(".sheet-cell");
  fireEvent.doubleClick(cells[0]);
  const stale = editor.current!;
  await act(async () => { await stale.onCommit(first.id); });
  fireEvent.doubleClick(cells[1]);
  const current = editor.current!;
  await act(async () => {
    stale.onChange(first.id);
    await stale.onCommit(first.id);
    stale.onCancel();
  });
  expect(onChange).toHaveBeenCalledTimes(1);
  expect(screen.getByRole("textbox", { name: "编辑草稿" })).toHaveValue("");
  expect(readCellDraft("grid-draft:cell")).toBeNull();
  await act(async () => { await current.onCommit(second.id); });
  expect(onChange.mock.calls).toEqual([
    [[{ id: row.id, version: 1, values: { status: first.id } }]],
    [[{ id: "next", version: 1, values: { status: second.id } }]],
  ]);
});

it("adds and toggles cells with Command or Ctrl without editing gaps on paste or Delete", async () => {
  const second = { ...field, id: "other", name: "其他" };
  const { onChange } = mount(false, [field, second], [row, { ...row, id: "next" }]);
  const grid = screen.getByRole("grid");
  const cells = grid.querySelectorAll(".sheet-cell");
  fireEvent.pointerDown(cells[0], { button: 0, pointerId: 1 });
  fireEvent.pointerDown(cells[3], { button: 0, pointerId: 1, metaKey: true });
  expect(grid.querySelectorAll('[role=gridcell][aria-selected="true"]')).toHaveLength(2);
  fireEvent.paste(grid, { clipboardData: { getData: () => "填充" } });
  expect(onChange).toHaveBeenLastCalledWith([
    { id: "row", version: 1, values: { field: "填充" } },
    { id: "next", version: 1, values: { other: "填充" } },
  ]);
  fireEvent.keyDown(grid, { key: "Delete" });
  expect(onChange).toHaveBeenLastCalledWith([
    { id: "row", version: 1, values: { field: null } },
    { id: "next", version: 1, values: { other: null } },
  ]);
  fireEvent.pointerDown(cells[0], { button: 0, ctrlKey: true });
  expect(cells[0]).toHaveAttribute("aria-selected", "false");
  expect(cells[3]).toHaveClass("active");
});

it("uses a visible rectangle for drag, Shift+click and Shift+arrow across rows and columns", () => {
  mount(false, [field, { ...field, id: "other", name: "其他" }], [row, { ...row, id: "next" }]);
  const grid = screen.getByRole("grid");
  const cells = grid.querySelectorAll(".sheet-cell");
  fireEvent.pointerDown(cells[0], { pointerId: 1, button: 0 });
  fireEvent.pointerOver(cells[3], { pointerId: 1, buttons: 1 });
  fireEvent.pointerUp(cells[3], { pointerId: 1 });
  expect(grid.querySelectorAll("[data-range]")).toHaveLength(4);
  expect(cells[0].getAttribute("data-range")).toContain("top");
  expect(cells[3].getAttribute("data-range")).toContain("bottom");
  fireEvent.keyDown(grid, { key: "ArrowLeft", shiftKey: true });
  expect(grid.querySelectorAll("[data-range]")).toHaveLength(2);
  fireEvent.pointerDown(cells[3], { shiftKey: true, button: 0 });
  expect(grid.querySelectorAll("[data-range]")).toHaveLength(4);
});

it("rounds fractional resize endpoints and never commits cancelled or no-op gestures", () => {
  const { onWidth } = mount();
  const handle = screen.getByRole("separator", { name: "调整内容列宽" });
  Object.defineProperty(handle, "setPointerCapture", { value: vi.fn() });
  const down = () => fireEvent.pointerDown(handle, { button: 0, clientX: 500.25, pointerId: 2 });
  down();
  fireEvent.pointerMove(handle, { clientX: 534.5, pointerId: 2 });
  fireEvent.pointerCancel(handle, { pointerId: 2 });
  fireEvent.pointerUp(handle, { clientX: 534.5, pointerId: 2 });
  down();
  fireEvent.pointerUp(handle, { clientX: 500.5, pointerId: 2 });
  expect(onWidth).not.toHaveBeenCalled();
  down();
  fireEvent.pointerUp(handle, { clientX: 529.875, pointerId: 2 });
  expect(onWidth).toHaveBeenCalledExactlyOnceWith("field", 210);
});
