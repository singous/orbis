import { useState } from "react";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, userEvent, within } from "storybook/test";
import { SearchField } from "./index";

const meta = {
  title: "Brand/SearchField",
  component: SearchField,
  args: { "aria-label": "搜索文档", value: "", onValueChange: () => {} },
} satisfies Meta<typeof SearchField>;
export default meta;

export const ClearAndContinue: StoryObj<typeof meta> = {
  render: function ControlledSearch(args) {
    const [value, setValue] = useState(args.value);
    return <SearchField {...args} className="w-72" value={value} onValueChange={setValue} />;
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const input = canvas.getByRole("searchbox", { name: "搜索文档" });
    await userEvent.type(input, "Orbis");
    await userEvent.tab();
    await expect(canvas.getByRole("button", { name: "清空搜索" })).toHaveFocus();
    await userEvent.keyboard("{Enter}");
    await expect(input).toHaveValue("");
    await expect(input).toHaveFocus();
    await expect(canvas.queryByRole("button")).not.toBeInTheDocument();
  },
};
