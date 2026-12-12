import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, userEvent, within } from "storybook/test";
import { Button } from "../button";
import { Textarea } from "../textarea";
import { Input } from "./index";
const meta = { title: "Primitives/Input", component: Input } satisfies Meta<typeof Input>;
export default meta;
type Story = StoryObj<typeof meta>;
export const States: Story = { render: () => <div className="grid gap-4"><label>名称<Input placeholder="输入名称" /></label><label>只读<Input readOnly value="现有名称" /></label><label>不可用<Input disabled value="不可编辑" /></label><label>错误<Input aria-invalid="true" aria-describedby="input-error" /></label><p id="input-error">请输入名称</p></div>, play: async ({ canvasElement }) => { const canvas = within(canvasElement); await userEvent.type(canvas.getByRole("textbox", { name: "名称" }), "我的名称"); await expect(canvas.getByRole("textbox", { name: "名称" })).toHaveValue("我的名称"); await expect(canvas.getByRole("textbox", { name: "只读" })).toHaveAttribute("readonly"); await expect(canvas.getByRole("textbox", { name: "不可用" })).toBeDisabled(); } };

const sizes = ["xs", "sm", "default", "lg", "xl"] as const;

export const FieldSizes: Story = {
  render: () => (
    <div className="grid gap-4">
      {sizes.map(size => (
        <div key={size} className="grid grid-cols-[1fr_auto] items-center gap-2">
          <Input aria-label={size} size={size} placeholder={size} />
          <Button size={size}>提交</Button>
          <Textarea aria-label={size + " 正文"} size={size} className="col-span-full" />
        </div>
      ))}
      <Input aria-label="原生宽度" size={24} />
    </div>
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const buttons = canvas.getAllByRole("button");
    let previous = 0;
    for (const [index, size] of sizes.entries()) {
      const input = canvas.getByRole("textbox", { name: size });
      await expect(input).not.toHaveAttribute("size");
      await expect(input.offsetHeight).toBe(buttons[index].offsetHeight);
      const textarea = canvas.getByRole("textbox", { name: size + " 正文" });
      await expect(textarea.offsetHeight).toBeGreaterThan(previous);
      previous = textarea.offsetHeight;
    }
    await expect(canvas.getByRole("textbox", { name: "原生宽度" })).toHaveAttribute("size", "24");
  },
};
