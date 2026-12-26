"use client"

import { Slider } from "@base-ui/react/slider"
import { Progress as ProgressPrimitive } from "@base-ui/react/progress"
import { mergeStateClassName } from "../internal/state-class-name"

function Progress({
  className,
  children,
  value,
  ...props
}: ProgressPrimitive.Root.Props) {
  return (
    <ProgressPrimitive.Root
      value={value}
      data-slot="progress"
      className={mergeStateClassName("flex flex-wrap gap-3", className)}
      {...props}
    >
      {children}
      <ProgressTrack>
        <ProgressIndicator />
      </ProgressTrack>
    </ProgressPrimitive.Root>
  )
}

function ProgressTrack({ className, ...props }: ProgressPrimitive.Track.Props) {
  return (
    <ProgressPrimitive.Track
      className={mergeStateClassName(
        "relative flex h-1 w-full items-center overflow-x-hidden rounded-full bg-muted",
        className
      )}
      data-slot="progress-track"
      {...props}
    />
  )
}

function ProgressIndicator({
  className,
  ...props
}: ProgressPrimitive.Indicator.Props) {
  return (
    <ProgressPrimitive.Indicator
      data-slot="progress-indicator"
      className={mergeStateClassName("h-full bg-primary transition-all data-indeterminate:w-1/3 data-indeterminate:animate-pulse motion-reduce:animate-none motion-reduce:transition-none", className)}
      {...props}
    />
  )
}

function ProgressLabel({ className, ...props }: ProgressPrimitive.Label.Props) {
  return (
    <ProgressPrimitive.Label
      className={mergeStateClassName("text-sm font-medium", className)}
      data-slot="progress-label"
      {...props}
    />
  )
}

function ProgressValue({ className, ...props }: ProgressPrimitive.Value.Props) {
  return (
    <ProgressPrimitive.Value
      className={mergeStateClassName(
        "ml-auto text-sm text-muted-foreground tabular-nums",
        className
      )}
      data-slot="progress-value"
      {...props}
    />
  )
}

// 进度的可编辑形态。拖动期间只更新预览，释放后由调用方保存一次。
function ProgressSlider({ label, value, readOnly, onValueChange, onValueCommitted }: {
  label: string
  value: number | null
  readOnly?: boolean
  onValueChange: (value: number) => void
  onValueCommitted?: (value: number, keyboard: boolean) => void
}) {
  return (
    <Slider.Root
      data-slot="progress-slider"
      className="group/progress flex min-w-0 flex-1 items-center gap-1.5 select-none"
      min={0} max={100} step={1} value={value ?? 0}
      onValueChange={(next, details) => {
        if (readOnly) details.cancel()
        else onValueChange(next)
      }}
      onValueCommitted={(next, details) => {
        if (!readOnly) onValueCommitted?.(next, details.reason === "keyboard")
      }}
    >
      <Slider.Control className="flex h-6 min-w-0 flex-1 touch-none items-center cursor-pointer px-1.5">
        <Slider.Track className="relative h-[5px] w-full rounded-full bg-accent forced-colors:border">
          <Slider.Indicator className={value === 100 ? "h-full rounded-full bg-(--status-success)" : "h-full rounded-full bg-primary"} />
          <Slider.Thumb
            aria-readonly={readOnly} aria-label={label}
            getAriaValueText={(_, n) => value === null ? "未设置" : n + "%"}
            className="size-3 rounded-full border-2 border-card bg-primary shadow-sm transition-transform duration-100 group-hover/progress:scale-110 focus-within:ring-2 focus-within:ring-ring focus-within:ring-offset-1 focus-within:ring-offset-card motion-reduce:transition-none forced-colors:border-current"
          />
        </Slider.Track>
      </Slider.Control>
      <span aria-hidden="true" className="min-w-8 shrink-0 text-end text-xs text-muted-foreground tabular-nums">
        {value === null ? "—" : value + "%"}
      </span>
    </Slider.Root>
  )
}

export {
  ProgressSlider,
  Progress,
  ProgressTrack,
  ProgressIndicator,
  ProgressLabel,
  ProgressValue,
}
