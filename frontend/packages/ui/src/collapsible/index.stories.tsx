import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, userEvent, within } from "storybook/test";
import { Button } from "../button";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "./index";

const meta = { title: "Brand/Collapsible", component: Collapsible } satisfies Meta<typeof Collapsible>;
export default meta;

export const Disclosure: StoryObj<typeof meta> = {
  render: () => <Collapsible>
    <CollapsibleTrigger render={<Button variant="ghost" />}>常用笔记本</CollapsibleTrigger>
    <CollapsibleContent>工作记录</CollapsibleContent>
  </Collapsible>,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const trigger = canvas.getByRole("button", { name: "常用笔记本" });
    trigger.focus();
    await userEvent.keyboard("{Enter}");
    await expect(trigger).toHaveAttribute("aria-expanded", "true");
    await expect(canvas.getByText("工作记录")).toBeVisible();
    await userEvent.keyboard(" ");
    await expect(trigger).toHaveAttribute("aria-expanded", "false");
    await expect(trigger).toHaveFocus();
  },
};
