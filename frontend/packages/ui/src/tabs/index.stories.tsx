import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, userEvent, waitFor, within } from "storybook/test";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "./index";
function Example() { return <Tabs defaultValue="one"><TabsList aria-label="内容"><TabsTrigger value="one">内容一</TabsTrigger><TabsTrigger value="two">内容二</TabsTrigger><TabsTrigger value="three" disabled>不可用</TabsTrigger></TabsList><TabsContent value="one">第一部分</TabsContent><TabsContent value="two">第二部分</TabsContent></Tabs>; }
const meta = { title: "Primitives/Tabs", component: Example } satisfies Meta<typeof Example>;
export default meta;
type Story = StoryObj<typeof meta>;
export const Keyboard: Story = { play: async ({ canvasElement }) => {
  const canvas = within(canvasElement);
  const first = canvas.getByRole("tab", { name: "内容一" });
  first.focus();
  await userEvent.keyboard("{ArrowRight}");
  const second = canvas.getByRole("tab", { name: "内容二" });
  await expect(second).toHaveFocus();
  await expect(canvas.getByRole("tabpanel", { name: "内容一" })).toBeVisible();
  await userEvent.keyboard("{Enter}");
  await expect(canvas.getByRole("tabpanel", { name: "内容二" })).toHaveTextContent("第二部分");
  await userEvent.keyboard("{ArrowRight}");
  const disabled = canvas.getByRole("tab", { name: "不可用" });
  await expect(disabled).toHaveFocus();
  await userEvent.keyboard("{Enter}");
  await expect(canvas.getByRole("tabpanel", { name: "内容二" })).toBeVisible();
  await userEvent.keyboard("{ArrowRight}");
  await expect(first).toHaveFocus();
  await userEvent.keyboard("{Enter}");
  await expect(canvas.getByRole("tabpanel", { name: "内容一" })).toBeVisible();
} };

export const Automatic: Story = { render: () => <Tabs defaultValue="one"><TabsList aria-label="自动切换" activateOnFocus><TabsTrigger value="one">内容一</TabsTrigger><TabsTrigger value="two">内容二</TabsTrigger></TabsList><TabsContent value="one">第一部分</TabsContent><TabsContent value="two">第二部分</TabsContent></Tabs>, play: async ({ canvasElement }) => {
  const canvas = within(canvasElement);
  canvas.getByRole("tab", { name: "内容一" }).focus();
  await userEvent.keyboard("{ArrowRight}");
  await expect(canvas.getByRole("tab", { name: "内容二" })).toHaveFocus();
  await expect(canvas.getByRole("tabpanel", { name: "内容二" })).toBeVisible();
} };

export const Attached: Story = {
  render: () => (
    <Tabs defaultValue="grid" className="w-96 gap-0 bg-card">
      <TabsList variant="attached" aria-label="展示方式" activateOnFocus>
        <TabsTrigger value="grid">表格</TabsTrigger>
        <TabsTrigger value="board">看板</TabsTrigger>
        <TabsTrigger value="timeline">时间线</TabsTrigger>
      </TabsList>
      <TabsContent className="p-4" value="grid">全部记录</TabsContent>
      <TabsContent className="p-4" value="board">按进度分组</TabsContent>
      <TabsContent className="p-4" value="timeline">按日期排列</TabsContent>
    </Tabs>
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    canvas.getByRole("tab", { name: "表格" }).focus();
    await userEvent.keyboard("{ArrowRight}");
    const selected = canvas.getByRole("tab", { name: "看板" });
    await expect(selected).toHaveFocus();
    await expect(selected).toHaveAttribute("aria-selected", "true");
    const panel = canvas.getByRole("tabpanel", { name: "看板" });
    await expect(panel).toBeVisible();
    await waitFor(() => expect(selected.getBoundingClientRect().bottom).toBeCloseTo(panel.getBoundingClientRect().top, 0));
  },
};
