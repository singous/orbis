import type { ComponentProps } from "react";
import { cn } from "../cn";

type ButtonGroupProps = ComponentProps<"div"> & {
  variant?: "default" | "joined";
};

// 分隔线跟随实际渲染的按钮，权限隐藏、菜单触发器和弹层不会留下空位。
const joined = [
  "h-8 shrink-0 rounded-lg bg-secondary text-secondary-foreground",
  "[&>button]:relative [&>button]:h-full [&>button]:rounded-none [&>button]:border-transparent [&>button]:bg-transparent [&>button]:text-inherit",
  "[&>button:first-of-type]:rounded-s-lg [&>button:last-of-type]:rounded-e-lg",
  "[&>button:hover]:bg-foreground/5 [&>button[aria-expanded=true]]:bg-foreground/10 [&>button:focus-visible]:z-10",
  "[&>button~button]:before:pointer-events-none [&>button~button]:before:absolute [&>button~button]:before:-start-px [&>button~button]:before:h-4 [&>button~button]:before:w-px [&>button~button]:before:bg-current/20",
];

export function ButtonGroup({ className, variant = "default", ...props }: ButtonGroupProps) {
  return (
    <div
      {...props}
      data-slot="button-group"
      data-variant={variant}
      role="group"
      className={cn(
        "inline-flex w-fit min-w-0 items-stretch",
        variant === "joined" ? joined : "gap-1 rounded-xl bg-muted/60 p-1",
        className,
      )}
    />
  );
}
