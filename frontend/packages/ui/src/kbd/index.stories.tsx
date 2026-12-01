import type { Meta, StoryObj } from "@storybook/react-vite";
import { Kbd, KbdGroup } from "./index";

const meta = { title: "Brand/Kbd", component: Kbd } satisfies Meta<typeof Kbd>;
export default meta;

export const Shortcut: StoryObj<typeof meta> = {
  render: () => <p className="flex items-center gap-2">搜索文档<KbdGroup><Kbd>⌘</Kbd><Kbd>K</Kbd></KbdGroup></p>,
};
