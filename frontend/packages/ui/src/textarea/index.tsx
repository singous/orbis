import { fieldFocus } from "../internal/field-focus"
import * as React from "react"
import { cn } from "cn"
import type { ControlSize } from "../internal/control-size"
import { fieldSizes } from "../internal/field-sizes"

type TextareaProps = React.ComponentProps<"textarea"> & { size?: ControlSize }

function Textarea({ className, size = "default", ...props }: TextareaProps) {
  return (
    <textarea
      data-slot="textarea"
      className={cn(
        fieldFocus,
        "flex field-sizing-content min-h-16 w-full rounded-lg border border-input bg-transparent px-2.5 py-2 text-base transition-colors outline-none placeholder:text-muted-foreground disabled:cursor-not-allowed disabled:bg-input/50 disabled:opacity-50 md:text-sm dark:bg-input/30 dark:disabled:bg-input/80",
        fieldSizes[size].textarea,
        className
      )}
      {...props}
    />
  )
}

export { Textarea }
