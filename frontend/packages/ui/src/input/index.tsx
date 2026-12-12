import * as React from "react"
import { Input as InputPrimitive } from "@base-ui/react/input"
import { cn } from "cn"
import type { ControlSize } from "../internal/control-size"
import { fieldSizes } from "../internal/field-sizes"

type InputProps = Omit<React.ComponentProps<"input">, "size"> & { size?: number | ControlSize }

function Input({ className, type, size = "default", ...props }: InputProps) {
  return (
    <InputPrimitive
      type={type}
      size={typeof size === "number" ? size : undefined}
      data-slot="input"
      className={cn(
        "h-8 w-full min-w-0 rounded-sm border border-transparent bg-muted px-3 py-1 text-base transition-colors outline-none file:inline-flex file:h-6 file:border-0 file:bg-transparent file:text-sm file:font-medium file:text-foreground placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 disabled:pointer-events-none disabled:cursor-not-allowed disabled:opacity-50 aria-invalid:border-destructive aria-invalid:ring-3 aria-invalid:ring-destructive/20 md:text-sm dark:aria-invalid:border-destructive/50 dark:aria-invalid:ring-destructive/40",
        typeof size === "string" && fieldSizes[size].input,
        className
      )}
      {...props}
    />
  )
}

export { Input }
