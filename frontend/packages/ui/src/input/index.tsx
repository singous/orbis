import { fieldFrame, type FieldVariant } from "../internal/field-focus"
import * as React from "react"
import { Input as InputPrimitive } from "@base-ui/react/input"
import { cn } from "cn"
import type { ControlSize } from "../internal/control-size"
import { fieldSizes } from "../internal/field-sizes"

type InputProps = Omit<React.ComponentProps<"input">, "size"> & { variant?: FieldVariant; size?: number | ControlSize }

function Input({ className, type, size = "default", variant = "default", ...props }: InputProps) {
  return (
    <InputPrimitive
      type={type}
      size={typeof size === "number" ? size : undefined}
      data-slot="input"
      className={cn(
        fieldFrame(variant, "rounded-sm border border-transparent bg-muted"),
        "h-8 w-full min-w-0 px-3 py-1 text-base transition-colors outline-none file:inline-flex file:h-6 file:border-0 file:bg-transparent file:text-sm file:font-medium file:text-foreground placeholder:text-muted-foreground disabled:pointer-events-none disabled:cursor-not-allowed disabled:opacity-50 md:text-sm",
        typeof size === "string" && fieldSizes[size].input,
        className
      )}
      {...props}
    />
  )
}

export { Input }
