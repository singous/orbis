import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, userEvent, waitFor, within } from "storybook/test";
import { Button } from "../button";
import { DropdownMenuItem } from "../dropdown-menu";
import { Toolbar, ToolbarButton } from "../toolbar";
import { ToolbarOverflow } from "./index";

const meta = {
  title: "Brand/ToolbarOverflow",
  component: ToolbarOverflow,
  args: { label: "更多操作", children: <DropdownMenuItem>复制</DropdownMenuItem> },
} satisfies Meta<typeof ToolbarOverflow>;
export default meta;

export const Keyboard: StoryObj<typeof meta> = {
  render: args => (
    <Toolbar aria-label="列表工具">
      <ToolbarButton render={<Button variant="ghost" />}>查看</ToolbarButton>
      <ToolbarOverflow {...args} />
    </Toolbar>
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const page = within(canvasElement.ownerDocument.body);
    const trigger = canvas.getByRole("button", { name: "更多操作" });
    canvas.getByRole("button", { name: "查看" }).focus();
    await userEvent.keyboard("{ArrowRight}");
    await expect(trigger).toHaveFocus();
    await userEvent.keyboard("{Enter}");
    const item = await page.findByRole("menuitem", { name: "复制" });
    await waitFor(() => expect(item).toBeVisible());
    await userEvent.keyboard("{Escape}");
    await waitFor(() => expect(trigger).toHaveFocus());
  },
};
