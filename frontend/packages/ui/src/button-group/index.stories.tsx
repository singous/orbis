import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, userEvent, within } from "storybook/test";
import { useState } from "react";
import { Button } from "../button";
import { MessageSquare, MoreHorizontal, Share2 } from "../icons";
import { ButtonGroup } from "./index";

const meta = { title: "Brand/ButtonGroup", component: ButtonGroup } satisfies Meta<typeof ButtonGroup>;
export default meta;

function Example() {
  const [preview, setPreview] = useState(false);
  return (
    <ButtonGroup aria-label="表单视图">
      <Button size="sm" variant={preview ? "ghost" : "secondary"} aria-pressed={!preview} onClick={() => setPreview(false)}>编辑</Button>
      <Button size="sm" variant={preview ? "secondary" : "ghost"} aria-pressed={preview} onClick={() => setPreview(true)}>预览</Button>
    </ButtonGroup>
  );
}

export const ViewActions: StoryObj<typeof meta> = {
  render: () => <Example />,
  play: async ({ canvasElement }) => {
    const group = within(within(canvasElement).getByRole("group", { name: "表单视图" }));
    await userEvent.click(group.getByRole("button", { name: "预览" }));
    await expect(group.getByRole("button", { name: "预览" })).toHaveAttribute("aria-pressed", "true");
    await expect(group.getByRole("button", { name: "编辑" })).toHaveAttribute("aria-pressed", "false");
  },
};

export const Joined: StoryObj<typeof meta> = {
  render: () => (
    <ButtonGroup variant="joined" aria-label="文档操作">
      <Button variant="ghost" startIcon={<Share2 />}>分享</Button>
      <Button variant="ghost" size="icon" aria-label="评论与历史"><MessageSquare /></Button>
      <Button variant="ghost" size="icon" aria-label="更多文档操作"><MoreHorizontal /></Button>
    </ButtonGroup>
  ),
  play: async ({ canvasElement }) => {
    const group = within(canvasElement).getByRole("group", { name: "文档操作" });
    const [share, comment, more] = within(group).getAllByRole("button");
    await expect(getComputedStyle(share, "::before").content).toBe("none");
    for (const action of [comment, more]) {
      const divider = getComputedStyle(action, "::before");
      await expect(divider.width).toBe("1px");
      await expect(parseFloat(divider.height)).toBeLessThan(action.offsetHeight);
    }
    share.focus();
    await userEvent.tab();
    await expect(comment).toHaveFocus();
    await userEvent.tab();
    await expect(more).toHaveFocus();
  },
};
