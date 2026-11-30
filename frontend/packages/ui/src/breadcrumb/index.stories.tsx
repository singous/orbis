import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, within } from "storybook/test";
import { Breadcrumb, BreadcrumbItem, BreadcrumbLink, BreadcrumbList, BreadcrumbPage, BreadcrumbSeparator } from "./index";

const meta = { title: "Brand/Breadcrumb", component: Breadcrumb } satisfies Meta<typeof Breadcrumb>;
export default meta;

export const DocumentPath: StoryObj<typeof meta> = {
  render: () => <Breadcrumb aria-label="文档位置">
    <BreadcrumbList>
      <BreadcrumbItem><BreadcrumbLink href="#notebooks">笔记本</BreadcrumbLink></BreadcrumbItem>
      <BreadcrumbSeparator />
      <BreadcrumbItem><BreadcrumbPage>工作记录</BreadcrumbPage></BreadcrumbItem>
    </BreadcrumbList>
  </Breadcrumb>,
  play: async ({ canvasElement }) => {
    const nav = within(within(canvasElement).getByRole("navigation", { name: "文档位置" }));
    await expect(nav.getByRole("link", { name: "笔记本" })).toHaveAttribute("href", "#notebooks");
    await expect(nav.getByText("工作记录")).toHaveAttribute("aria-current", "page");
  },
};
