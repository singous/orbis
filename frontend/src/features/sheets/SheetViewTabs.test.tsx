import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { newField, newView, type Sheet, type View } from "./model";
import { SheetViewTabs } from "./SheetViewTabs";

vi.mock("../../shared/api/request-feedback", () => ({ reportError: vi.fn() }));

const sheet = { definition: { fields: [newField()] } } as Sheet;
const views = ["表格", "任务", "排期"].map((name, index) =>
  ({ ...newView(sheet, index === 1 ? "kanban" : "grid"), name, id: name }));
const order = () => screen.getAllByRole("tab").map(tab => tab.textContent);

function mount(editable = true) {
  const onSelect = vi.fn();
  let reject!: (error: Error) => void;
  const onOrder = vi.fn((_next: View[]) => new Promise<void>((_, fail) => { reject = fail; }));
  render(<SheetViewTabs views={views} activeId="表格" editable={editable} rename={null}
    onRename={vi.fn()} onSaveName={vi.fn()} onSelect={onSelect} onIntent={vi.fn()}
    onMenu={vi.fn()} onOrder={onOrder} />);
  const [first, second] = screen.getAllByRole("tab");
  const strip = first.closest<HTMLElement>("[data-reorder-scope]")!;
  Object.defineProperties(strip, { clientWidth: { value: 450 }, clientHeight: { value: 44 } });
  vi.spyOn(strip, "getBoundingClientRect").mockReturnValue(new DOMRect(0, 0, 450, 44));
  vi.spyOn(first, "getBoundingClientRect").mockReturnValue(new DOMRect(0, 0, 150, 44));
  const original = document.elementFromPoint;
  Object.defineProperty(document, "elementFromPoint", { value: () => first, configurable: true });
  const restore = () => Object.defineProperty(document, "elementFromPoint", { value: original, configurable: true });
  Object.defineProperty(second, "setPointerCapture", { value: vi.fn() });
  function drag(cancel = false) {
    const event = { button: 0, pointerId: 11, clientY: 20, pointerType: "mouse" };
    fireEvent.pointerDown(second, { ...event, clientX: 190 });
    if (editable) act(() => second.focus());
    expect(onSelect).not.toHaveBeenCalled();
    fireEvent.pointerMove(second, { ...event, clientX: 50 });
    if (cancel) fireEvent.pointerCancel(second, event);
    else fireEvent.pointerUp(second, { ...event, clientX: 50 });
    fireEvent.lostPointerCapture(second, event);
    restore();
  }
  return { first, second, drag, onSelect, onOrder, fail: () => reject(new Error("conflict")) };
}

afterEach(() => { cleanup(); vi.restoreAllMocks(); });

it("previews a drop without switching tabs and restores the original order on failure", async () => {
  const { second, drag, onSelect, onOrder, fail } = mount();
  drag();
  fireEvent.click(second, { detail: 1 });
  expect(onOrder).toHaveBeenCalledExactlyOnceWith([views[1], views[0], views[2]]);
  expect(onSelect).not.toHaveBeenCalled();
  expect(order()).toEqual(["任务", "表格", "排期"]);
  await act(async () => fail());
  await waitFor(() => expect(order()).toEqual(["表格", "任务", "排期"]));
});

it("leaves selection, order and saved views alone on cancel", () => {
  const { drag, onOrder, onSelect } = mount();
  drag(true);
  expect(onSelect).not.toHaveBeenCalled();
  expect(onOrder).not.toHaveBeenCalled();
  expect(order()).toEqual(["表格", "任务", "排期"]);
});

it("does not allow pointer or keyboard reordering when read-only", () => {
  const { first, drag, onOrder } = mount(false);
  drag();
  fireEvent.keyDown(first, { key: "ArrowRight", altKey: true, shiftKey: true });
  expect(onOrder).not.toHaveBeenCalled();
});
