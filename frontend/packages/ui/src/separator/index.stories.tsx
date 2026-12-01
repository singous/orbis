import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, within } from "storybook/test";
import { Separator } from "./index";

const meta = { title: "Brand/Separator", component: Separator } satisfies Meta<typeof Separator>;
export default meta;

export const Orientations: StoryObj<typeof meta> = {
  render: () => <div className="grid max-w-sm gap-2">
    <span>文档</span><Separator /><div className="flex gap-2">复制<Separator orientation="vertical" />粘贴</div>
  </div>,
  play: async ({ canvasElement }) => {
    const separators = within(canvasElement).getAllByRole("separator");
    await expect(separators).toHaveLength(2);
    await expect(separators[1]).toHaveAttribute("aria-orientation", "vertical");
  },
};
