import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, userEvent, within } from "storybook/test";
import { Layers, Tag } from "@orbis/ui/icons";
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

export const Filters: StoryObj<typeof meta> = {
  render: () => (
    <ToggleGroup variant="filter" aria-label="按标签筛选" defaultValue={["all"]}>
      <ToggleGroupItem value="all"><Layers aria-hidden="true" />全部 (3)</ToggleGroupItem>
      <ToggleGroupItem value="design"><Tag aria-hidden="true" />设计 (1)</ToggleGroupItem>
    </ToggleGroup>
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const all = canvas.getByRole("button", { name: "全部 (3)" });
    const design = canvas.getByRole("button", { name: "设计 (1)" });
    await expect(all).toHaveAttribute("aria-pressed", "true");
    all.focus();
    await userEvent.keyboard("{ArrowRight} ");
    await expect(design).toHaveFocus();
    await expect(design).toHaveAttribute("aria-pressed", "true");
    await expect(all).toHaveAttribute("aria-pressed", "false");
  },
};

export const DarkFilters: StoryObj<typeof meta> = { ...Filters, globals: { theme: "dark" } };
