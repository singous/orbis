import type { Meta, StoryObj } from "@storybook/react-vite";
import { useState } from "react";
import { expect, within } from "storybook/test";
import { Progress, ProgressLabel, ProgressSlider, ProgressValue } from "./index";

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

function EditableProgress() {
  const [value, setValue] = useState(35);
  return <div className="flex w-48"><ProgressSlider label="任务进度" value={value} onValueChange={setValue} /></div>;
}
export const Editable: StoryObj<typeof meta> = {
  args: { value: 35 },
  render: () => <EditableProgress />,
  play: async ({ canvasElement }) => {
    const slider = within(canvasElement).getByRole("slider", { name: "任务进度" });
    await expect(slider).toHaveAttribute("aria-valuenow", "35");
  },
};
