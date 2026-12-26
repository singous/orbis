import { fieldFrame, type FieldVariant } from "../internal/field-focus"
import * as React from "react"
import { cn } from "cn"
import type { ControlSize } from "../internal/control-size"
import { fieldSizes } from "../internal/field-sizes"

type TextareaProps = React.ComponentProps<"textarea"> & { variant?: FieldVariant; size?: ControlSize }

function Textarea({ className, size = "default", variant = "default", ...props }: TextareaProps) {
  return (
    <textarea
      data-slot="textarea"
      className={cn(
        fieldFrame(variant, "rounded-lg border border-input bg-transparent disabled:bg-input/50 dark:bg-input/30 dark:disabled:bg-input/80"),
        "flex field-sizing-content min-h-16 w-full px-2.5 py-2 text-base transition-colors outline-none placeholder:text-muted-foreground disabled:cursor-not-allowed disabled:opacity-50 md:text-sm",
        fieldSizes[size].textarea,
        className
      )}
      {...props}
    />
  )
}

export { Textarea }
