import type { ComponentProps, ReactNode } from "react";
import { AlertTriangle } from "../icons";
import { cn } from "../cn";

type InlineAlertProps = Omit<ComponentProps<"div">, "role"> & {
  role?: "alert" | "status";
  action?: ReactNode;
};

export function InlineAlert({ children, action, role = "alert", className, ...props }: InlineAlertProps) {
  return (
    <div
      {...props}
      role={role}
      className={cn(
        "flex flex-wrap items-center gap-x-3 gap-y-2 rounded-lg border px-3 py-2.5 text-sm",
        role === "alert" ? "border-destructive/20 bg-destructive/5 text-destructive" : "border-border bg-muted text-foreground",
        className,
      )}
    >
      <AlertTriangle aria-hidden="true" className="size-4 shrink-0" />
      <div className="min-w-0 flex-1 basis-32 wrap-anywhere">{children}</div>
      {action ? <div className="text-foreground">{action}</div> : null}
    </div>
  );
}
