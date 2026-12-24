import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, it, vi } from "vitest";
import { FieldDialog } from "../../src/features/data-tables/TableSettings";
import type { TableDefinition } from "../../src/features/data-tables/model";

afterEach(cleanup);

it("follows the type label until a legacy embedded table column is explicitly named", async () => {
  const definition: TableDefinition = {
    title: "通讯录", fields: [{ id: "name", name: "姓名", kind: "text", options: [] }],
    views: [], public_view_id: "", public_field_ids: [],
  };
  const user = userEvent.setup();
  const save = vi.fn();
  render(<FieldDialog definition={definition} field={null} onSave={save} onClose={() => {}} />);
  const name = screen.getByRole("textbox", { name: "字段名称" });
  const type = screen.getByRole("combobox", { name: "字段类型" });
  expect(name).toHaveValue("文本");
  await user.click(type);
  await user.click(await screen.findByRole("option", { name: "日期时间" }));
  expect(name).toHaveValue("日期时间");
  fireEvent.change(name, { target: { value: "纪念日" } });
  await user.click(type);
  await user.click(await screen.findByRole("option", { name: "文本" }));
  expect(name).toHaveValue("纪念日");
  await user.click(screen.getByRole("button", { name: "保存字段" }));
  expect(save.mock.calls[0][0].fields[1]).toMatchObject({ name: "纪念日", kind: "text" });
});
