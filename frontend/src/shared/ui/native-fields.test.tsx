import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, it, vi } from "vitest";
import { Input } from "@orbis/ui/input";
import { InputGroup, InputGroupInput } from "@orbis/ui/input-group";
import { Textarea } from "@orbis/ui/textarea";
import { Select, SelectTrigger, SelectValue, SelectContent, SelectItem } from "@orbis/ui/select";

it("keeps visible labels and an empty string as a real Select value", async () => {
  const change = vi.fn();
  const user = userEvent.setup();
  render(<><label>名称<Input defaultValue="原名称" /></label><Select value="name" onValueChange={change}>
    <SelectTrigger aria-label="分组"><SelectValue /></SelectTrigger>
    <SelectContent><SelectItem value="">不分组</SelectItem><SelectItem value="name">按名称</SelectItem></SelectContent>
  </Select></>);
  await user.clear(screen.getByRole("textbox", { name: "名称" }));
  await user.type(screen.getByRole("textbox", { name: "名称" }), "新名称");
  expect(screen.getByRole("textbox", { name: "名称" })).toHaveValue("新名称");
  await user.click(screen.getByRole("combobox", { name: "分组" }));
  await user.click(await screen.findByRole("option", { name: "不分组" }));
  expect(change).toHaveBeenCalledOnce();
  expect(change.mock.calls[0][0]).toBe("");
});

it("keeps the field focus ring on standalone fields and the outer input group only", async () => {
  const user = userEvent.setup();
  render(<>
    <Input aria-label="名称" />
    <Textarea aria-label="简介" aria-invalid="true" />
    <Input aria-label="标题" variant="embedded" />
    <Textarea aria-label="单元格" variant="embedded" />
    <InputGroup><InputGroupInput aria-label="搜索" /></InputGroup>
  </>);

  for (const label of ["名称", "简介"]) {
    const field = screen.getByLabelText(label);
    expect(field).toHaveClass("focus-visible:border-ring", "focus-visible:ring-1");
    expect(field).toHaveClass("aria-invalid:focus-visible:ring-destructive");
  }
  for (const label of ["标题", "单元格", "搜索"]) {
    const field = screen.getByLabelText(label);
    expect(field).toHaveClass("border-0", "caret-ring");
    expect(field.className).not.toMatch(/focus-visible:(border-|ring-)/);
    expect(field).not.toHaveAttribute("variant");
    await user.type(field, "测试");
    expect(field).toHaveValue("测试");
  }
  expect(screen.getByLabelText("搜索").parentElement).toHaveClass("has-[[data-slot=input]:focus-visible]:ring-1");
});
