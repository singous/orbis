import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, userEvent, within } from "storybook/test";
import { ToggleGroup, ToggleGroupItem } from "./index";

const meta = { title: "Brand/ToggleGroup", component: ToggleGroup } satisfies Meta<typeof ToggleGroup>;
export default meta;

export const VerticalSelection: StoryObj<typeof meta> = {
  render: () => <ToggleGroup aria-label="展示方式" defaultValue={["list"]} orientation="vertical" size="sm" variant="outline">
    <ToggleGroupItem value="list">列表</ToggleGroupItem>
    <ToggleGroupItem value="cards" size="lg" className={state => state.pressed ? "font-semibold" : undefined}>卡片</ToggleGroupItem>
  </ToggleGroup>,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const list = canvas.getByRole("button", { name: "列表" });
    const cards = canvas.getByRole("button", { name: "卡片" });
    list.focus();
    await userEvent.keyboard("{ArrowDown}");
    await expect(cards).toHaveFocus();
    await expect(cards).toHaveAttribute("data-size", "sm");
    await expect(cards).toHaveAttribute("data-variant", "outline");
    await userEvent.keyboard(" ");
    await expect(cards).toHaveAttribute("aria-pressed", "true");
    await expect(cards).toHaveClass("font-semibold");
    await expect(list).toHaveAttribute("aria-pressed", "false");
  },
};
