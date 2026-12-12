import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, userEvent, waitFor, within } from "storybook/test";
import { Badge } from "../badge";
import { Button } from "../button";
import { Card } from "./index";

const meta = { title: "Brand/Card", component: Card } satisfies Meta<typeof Card>;
export default meta;

export const Resource: StoryObj<typeof meta> = {
  render: () => (
    <Card render={<article />} className="grid w-72 gap-3 p-4">
      <Badge variant="info">设计</Badge>
      <strong>组件清单</strong>
      <Button variant="secondary">查看详情</Button>
    </Card>
  ),
  play: async ({ canvasElement, globals }) => {
    const canvas = within(canvasElement);
    const card = canvas.getByRole("article");
    const action = canvas.getByRole("button", { name: "查看详情" });
    await userEvent.unhover(card);
    if (globals.theme !== "dark") {
      await expect(action).toHaveStyle({ backgroundColor: "rgb(231, 234, 239)" });
    }
    const rest = getComputedStyle(card).boxShadow;
    await expect(rest).not.toBe("none");
    await userEvent.tab();
    await expect(action).toHaveFocus();
    await waitFor(() => expect(getComputedStyle(card).boxShadow).not.toBe(rest));
  },
};

export const Panel: StoryObj<typeof meta> = {
  render: () => (
    <Card appearance="panel" render={<article />} className="grid gap-3 p-8">
      <strong>项目资料</strong>
      <p>内容面板在聚焦和悬停时保留原有底色。</p>
      <Button variant="secondary" className="w-fit">管理权限</Button>
    </Card>
  ),
};

export const Dark: StoryObj<typeof meta> = { ...Resource, globals: { theme: "dark" } };
