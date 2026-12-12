import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, userEvent, within } from "storybook/test";
import { useState } from "react";
import { Button } from "./index";
import { ChevronDown, Plus } from "@orbis/ui/icons";
import { Input } from "@orbis/ui/input";
import { Spinner } from "@orbis/ui/spinner";
import { cn } from "@orbis/ui/cn";

const meta = { title: "Primitives/Button", component: Button, args: { children: "保存", onClick: fn() } } satisfies Meta<typeof Button>;
export default meta;
type Story = StoryObj<typeof meta>;
export const Variants: Story = { render: () => <div className="flex flex-wrap gap-3">{(["secondary", "bright", "default", "outline", "ghost", "destructive", "link"] as const).map(variant => <Button key={variant} variant={variant}>{variant}</Button>)}<Button disabled>不可用</Button></div> };
const surfaces = [
  { variant: "secondary", label: "浅色", background: "rgb(231, 234, 239)" },
  { variant: "bright", label: "亮色", background: "rgb(255, 255, 255)" },
  { variant: "default", label: "实色", background: "rgb(0, 0, 0)" },
] as const;

export const IconPositions: Story = {
  render: () => (
    <div className="grid gap-4">
      {surfaces.map(({ variant, label }) => (
        <div key={variant} role="group" aria-label={label} className="flex flex-wrap items-center gap-3">
          <Button variant={variant} startIcon={<Plus />}>新建</Button>
          <Button variant={variant} endIcon={<ChevronDown />}>选择</Button>
          <Button variant={variant} startIcon={<Plus />} endIcon={<ChevronDown />}>新建内容</Button>
          <Button variant={variant} size="icon" aria-label="添加"><Plus aria-hidden="true" /></Button>
        </div>
      ))}
    </div>
  ),
  play: async ({ canvasElement, globals }) => {
    const canvas = within(canvasElement);
    for (const { label, background } of surfaces) {
      const group = within(canvas.getByRole("group", { name: label }));
      const start = group.getByRole("button", { name: "新建" });
      const end = group.getByRole("button", { name: "选择" });
      const both = group.getByRole("button", { name: "新建内容" });
      const icon = group.getByRole("button", { name: "添加" });
      await expect(start.firstElementChild).toHaveAttribute("data-icon", "inline-start");
      await expect(end.lastElementChild).toHaveAttribute("data-icon", "inline-end");
      await expect(both.querySelectorAll('[data-icon][aria-hidden="true"]')).toHaveLength(2);
      await expect(icon.querySelectorAll("svg")).toHaveLength(1);
      await expect(icon.offsetHeight).toBe(icon.offsetWidth);
      if (globals.theme !== "dark") {
        for (const button of [start, end, both, icon]) {
          await expect(button).toHaveStyle({ backgroundColor: background });
        }
      }
    }
  },
};

export const DarkIconPositions: Story = { ...IconPositions, globals: { theme: "dark" } };

export const Keyboard: Story = { play: async ({ canvasElement, args }) => {
  const button = within(canvasElement).getByRole("button", { name: "保存" });
  button.focus(); await userEvent.keyboard("{Enter}"); await userEvent.keyboard(" ");
  await expect(args.onClick).toHaveBeenCalledTimes(2);
} };
export const Loading: Story = {
  render: function LoadingExample(args) {
    const [pending, setPending] = useState(false);
    return <div className="flex gap-3"><Button {...args} disabled={pending} focusableWhenDisabled={pending} aria-busy={pending || undefined} onClick={event => { args.onClick?.(event); setPending(true); }}>{pending ? <Spinner aria-hidden="true" /> : null}{pending ? "保存中…" : "保存"}</Button><Button onClick={() => setPending(false)}>完成</Button></div>;
  },
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement), button = canvas.getByRole("button", { name: "保存" });
    await userEvent.click(button);
    await expect(button).toHaveFocus(); await expect(button).toHaveAttribute("aria-disabled", "true"); await expect(button).not.toHaveAttribute("disabled"); await expect(button).toHaveAttribute("aria-busy", "true"); await expect(button).toHaveAccessibleName("保存中…");
    await userEvent.keyboard("{Enter} "); await expect(args.onClick).toHaveBeenCalledTimes(1);
    await userEvent.tab(); await expect(canvas.getByRole("button", { name: "完成" })).toHaveFocus();
    await userEvent.tab({ shift: true }); await expect(button).toHaveFocus();
  },
};
export const Composition: Story = { render: args => <Button {...args} render={<button data-testid="composed" />}>组合按钮</Button>, play: async ({ canvasElement, args }) => {
  const canvas = within(canvasElement); await expect(canvas.getAllByRole("button")).toHaveLength(1); await userEvent.click(canvas.getByRole("button", { name: "组合按钮" })); await expect(args.onClick).toHaveBeenCalledTimes(1);
} };
export const Dark: Story = { ...Variants, globals: { theme: "dark" } };
export const ComposedLoading: Story = {
  render: function ComposedLoadingExample(args) {
    const [pending, setPending] = useState(false);
    return <Button render={<button onClick={args.onClick} />} disabled={pending} focusableWhenDisabled={pending} aria-busy={pending || undefined} onClick={() => setPending(true)}>{pending ? <Spinner aria-hidden="true" /> : null}{pending ? "保存中…" : "保存"}</Button>;
  },
  play: async ({ canvasElement, args }) => {
    const button = within(canvasElement).getByRole("button", { name: "保存" }); await userEvent.click(button);
    await expect(button).toHaveAccessibleName("保存中…"); await expect(button).toHaveFocus(); await expect(button).toHaveAttribute("aria-disabled", "true"); await expect(button).not.toHaveAttribute("disabled"); await expect(button.querySelector('[aria-hidden]')).toBeVisible();
    await userEvent.keyboard("{Enter} "); await expect(args.onClick).toHaveBeenCalledTimes(1);
  },
};
export const ComposedAccessibleName: Story = { render: () => <Button render={<button aria-label="编辑名称" />}><span aria-hidden="true">✎</span></Button>, play: async ({ canvasElement }) => { await expect(within(canvasElement).getByRole("button", { name: "编辑名称" })).not.toHaveAttribute("aria-labelledby"); } };
export const StateStyles: Story = { render: () => <Button disabled className="data-disabled:text-base" style={{ minWidth: 120 }}>不可用</Button>, play: async ({ canvasElement }) => { const button = within(canvasElement).getByRole("button", { name: "不可用" }); await expect(button).toBeDisabled(); await expect(button).toHaveStyle({ minWidth: "120px", fontSize: "16px" }); } };
export const CallerOverrides: Story = { render: () => <div className="grid gap-3"><Button className="rounded-full focus:outline-offset-4">胶囊按钮</Button><label>胶囊输入<Input className="rounded-full" /></label></div>, play: async ({ canvasElement }) => {
  const canvas = within(canvasElement); for (const element of [canvas.getByRole("button", { name: "胶囊按钮" }), canvas.getByRole("textbox", { name: "胶囊输入" })]) await expect(parseFloat(getComputedStyle(element).borderRadius)).toBeGreaterThanOrEqual(element.getBoundingClientRect().height / 2);
  await userEvent.tab();
  await expect(canvas.getByRole("button", { name: "胶囊按钮" })).toHaveFocus();
  await Promise.all(canvas.getByRole("button", { name: "胶囊按钮" }).getAnimations().map(animation => animation.finished));
  await expect(getComputedStyle(canvas.getByRole("button", { name: "胶囊按钮" })).outlineOffset).toBe("4px");
  await expect(getComputedStyle(canvas.getByRole("button", { name: "胶囊按钮" })).outlineStyle).toBe("none");
  await expect(cn("rounded-full", "rounded-lg")).toBe("rounded-lg"); await expect(cn("text-sm text-foreground", "text-base")).toBe("text-foreground text-base");
} };
export const NativeChildren: Story = { render: args => <Button {...args} aria-label="连接点" size="icon"><svg data-testid="direct-icon" aria-hidden="true" width="10" height="10"><path d="M0 5h10M5 0v10" /></svg></Button>, play: async ({ canvasElement, args }) => { const button = within(canvasElement).getByRole("button", { name: "连接点" }); await expect(button.firstElementChild).toBe(within(button).getByTestId("direct-icon")); button.focus(); await userEvent.keyboard("{Enter}"); await expect(args.onClick).toHaveBeenCalledTimes(1); } };
export const DangerHover: Story = { render: () => <Button variant="destructive">危险动作</Button>, play: async ({ canvasElement }) => { const button = within(canvasElement).getByRole("button", { name: "危险动作" }); await userEvent.hover(button); await Promise.all(button.getAnimations().map(animation => animation.finished)); } };
export const DarkDangerHover: Story = { ...DangerHover, globals: { theme: "dark" } };
