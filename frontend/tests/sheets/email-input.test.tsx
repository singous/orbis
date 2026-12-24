import { useState } from "react";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, it, vi } from "vitest";
import { ValueEditor } from "../../src/features/sheets/Cell";
import { CellEditor } from "../../src/features/sheets/CellEditor";
import { emailSuggestions, isIncompleteEmail } from "../../src/features/sheets/email";
import { newField, type Value } from "../../src/features/sheets/model";

afterEach(cleanup);
const field = { ...newField("email"), name: "联系邮箱" };
const auth = { accessToken: "test", refreshToken: null, onTokenRefresh: vi.fn(), onUnauthorized: vi.fn() };

it("suggests common providers while preserving the exact local part and filtering the suffix", () => {
  expect(emailSuggestions("a+dev")).toEqual(expect.arrayContaining(["a+dev@qq.com", "a+dev@163.com", "a+dev@gmail.com"]));
  expect(emailSuggestions("a+dev@")).toEqual(emailSuggestions("a+dev"));
  expect(emailSuggestions("Lin.Cheng+QA@Gm")).toEqual(["Lin.Cheng+QA@gmail.com"]);
  expect(emailSuggestions("lin@1")).toEqual(["lin@163.com", "lin@126.com", "lin@139.com"]);
  for (const value of ["", "@", "@qq", "bad@@g", "a b", "a@studio.example.org", "lin@gmail.com"]) {
    expect(emailSuggestions(value)).toEqual([]);
  }
  for (const value of ["name", "name@", "@gmail.com", "a@@g.com"]) expect(isIncompleteEmail(value)).toBe(true);
  for (const value of ["", "a@company.example", "Lin+Team@my.org"]) expect(isIncompleteEmail(value)).toBe(false);
});

function FieldValue() {
  const [value, setValue] = useState<Value>(null);
  return <ValueEditor field={field} value={value} onChange={setValue} />;
}

it("keeps a picked address on popup close and allows a custom address and explicit clearing", async () => {
  const user = userEvent.setup();
  render(<FieldValue />);
  const input = screen.getByRole("combobox", { name: "联系邮箱" });
  await user.type(input, "lin@1");
  await user.click(await screen.findByRole("option", { name: "lin@163.com" }));
  await waitFor(() => expect(screen.queryByRole("listbox")).toBeNull());
  expect(input).toHaveValue("lin@163.com");
  await user.clear(input);
  await user.type(input, "Lin+Team@studio.example.org");
  expect(screen.queryByRole("listbox")).toBeNull();
  await user.tab();
  expect(input).toHaveValue("Lin+Team@studio.example.org");
  await user.clear(input);
  expect(input).toHaveValue("");
});

it.each(["{Enter}", "{Tab}"])("selects the highlighted completion once with %s", async key => {
  const commit = vi.fn().mockResolvedValue(true);
  const user = userEvent.setup();
  function Editor() {
    const [value, setValue] = useState<Value>(null);
    return <CellEditor field={field} auth={auth} value={value} onChange={setValue} onCancel={vi.fn()} onCommit={commit} />;
  }
  render(<Editor />);
  const input = screen.getByRole("combobox", { name: "联系邮箱" });
  expect(input).toHaveFocus();
  await user.keyboard("lin@out");
  await screen.findByRole("option", { name: "lin@outlook.com" });
  await user.keyboard("{ArrowDown}" + key);
  expect(commit).toHaveBeenCalledExactlyOnceWith("lin@outlook.com", key === "{Tab}" ? "next" : undefined);
  expect(input).toHaveValue("lin@outlook.com");
});

it("lets Escape dismiss suggestions before cancelling the edit and never consumes IME confirmation", async () => {
  const commit = vi.fn().mockResolvedValue(true);
  const cancel = vi.fn();
  const user = userEvent.setup();
  render(<CellEditor field={field} auth={auth} value="lin" initial="l" onChange={vi.fn()} onCancel={cancel} onCommit={commit} />);
  const input = screen.getByRole("combobox", { name: "联系邮箱" });
  await screen.findByRole("listbox");
  fireEvent.keyDown(input, { key: "Enter", isComposing: true });
  expect(commit).not.toHaveBeenCalled();
  await user.keyboard("{Escape}");
  expect(cancel).not.toHaveBeenCalled();
  expect(input).toHaveValue("lin");
  await user.keyboard("{Escape}");
  expect(cancel).toHaveBeenCalledOnce();
  expect(commit).not.toHaveBeenCalled();
});
