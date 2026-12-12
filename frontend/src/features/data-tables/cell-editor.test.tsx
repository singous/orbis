import { fireEvent, render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { CellEditor } from "./CellEditor";
import type { TableField } from "./model";

const field: TableField = { id: "name", name: "名称", kind: "text", options: [] };

it("lets the caller determine who handles Enter, independently of surrounding grid markup", () => {
  const onChange = vi.fn();
  const onFlush = vi.fn();
  const props = { field, readOnly: false, value: "", onChange, onFlush };
  const view = render(<div role="grid"><CellEditor {...props} /></div>);
  const input = screen.getByRole("textbox", { name: "名称" });

  fireEvent.change(input, { target: { value: "草稿" } });
  expect(onChange).toHaveBeenCalledWith("草稿");
  fireEvent.keyDown(input, { key: "Enter", isComposing: true });
  expect(onFlush).not.toHaveBeenCalled();
  fireEvent.keyDown(input, { key: "Enter" });
  expect(onFlush).toHaveBeenCalledOnce();

  view.rerender(<div role="grid"><CellEditor {...props} enterKeyOwner="grid" /></div>);
  fireEvent.keyDown(input, { key: "Enter" });
  expect(onFlush).toHaveBeenCalledOnce();
  fireEvent.blur(input);
  expect(onFlush).toHaveBeenCalledTimes(2);
});
