import { groupFocus } from "../internal/field-focus";
import type { ComponentProps } from "react";
import { Input } from "../input";
import { cn } from "../cn";

function InputGroup({ className, ...props }: ComponentProps<"div">) {
  return (
    <div
      {...props}
      data-slot="input-group"
      className={cn(
        "flex min-w-0 items-center gap-2 rounded-lg border border-input bg-muted/60 px-2.5 transition-colors",
        groupFocus,
        "has-[[data-slot=input]:disabled]:opacity-50",
        className,
      )}
    />
  );
}

function InputGroupAddon({ className, ...props }: ComponentProps<"span">) {
  return <span {...props} data-slot="input-group-addon" className={cn("inline-flex shrink-0 items-center gap-1 text-sm text-muted-foreground", className)} />;
}

function InputGroupInput({ className, ...props }: ComponentProps<typeof Input>) {
  return (
    <Input
      {...props}
      className={cn("w-0 flex-1 rounded-none border-0 bg-transparent px-0 focus-visible:ring-0 disabled:opacity-100 aria-invalid:focus-visible:ring-0", className)}
    />
  );
}

export { InputGroup, InputGroupAddon, InputGroupInput };
