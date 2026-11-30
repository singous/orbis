import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, within } from "storybook/test";
import { Progress, ProgressLabel, ProgressValue } from "./index";

const meta = { title: "Brand/Progress", component: Progress } satisfies Meta<typeof Progress>;
export default meta;

export const Values: StoryObj<typeof meta> = {
  args: { value: 0 },
  render: () => <div className="grid max-w-sm gap-4">
    {([0, 50, 100, null] as const).map(value => <Progress key={String(value)} value={value}>
      <ProgressLabel>{value === null ? "等待进度" : `任务 ${value}`}</ProgressLabel><ProgressValue />
    </Progress>)}
  </div>,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    for (const value of [0, 50, 100]) {
      const bar = canvas.getByRole("progressbar", { name: `任务 ${value}` });
      await expect(bar).toHaveAttribute("aria-valuenow", String(value));
      await expect(within(bar).getByText(`${value}%`)).toBeVisible();
    }
    await expect(canvas.getByRole("progressbar", { name: "等待进度" })).not.toHaveAttribute("aria-valuenow");
  },
};
