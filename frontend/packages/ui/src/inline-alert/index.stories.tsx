import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, within } from "storybook/test";
import { Button } from "../button";
import { InlineAlert } from "./index";

const meta = { title: "Brand/InlineAlert", component: InlineAlert } satisfies Meta<typeof InlineAlert>;
export default meta;

export const Retry: StoryObj<typeof meta> = {
  args: { children: "无法读取最近编辑。", action: <Button type="button" variant="outline" size="sm">重试</Button> },
  play: async ({ canvasElement }) => {
    const alert = within(canvasElement).getByRole("alert");
    await expect(alert).toHaveTextContent("无法读取最近编辑。");
    await expect(within(alert).getByRole("button", { name: "重试" })).toBeVisible();
  },
};

export const Delayed: StoryObj<typeof meta> = {
  args: { role: "status", children: "连接恢复后会继续同步。" },
};
