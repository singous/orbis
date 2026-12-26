import { useState } from "react";
import { Button } from "@orbis/ui/button";
import { cn } from "@orbis/ui/cn";
import { Minus, Plus, Star, X } from "@orbis/ui/icons";
import { ProgressSlider } from "@orbis/ui/progress";
import type { Field, Value } from "./model";

type Props = {
  field: Field;
  value: Value | undefined;
  disabled?: boolean;
  onChange: (value: Value) => void;
};

export function RatingControl({ field, value, onChange, disabled, compact }: Props & { compact?: boolean }) {
  const [preview, setPreview] = useState<number>();
  return (
    <div role="group" aria-label={field.name} className="inline-flex min-w-0 items-center text-(--status-warning)"
      onPointerLeave={() => setPreview(undefined)}
      onBlur={() => setPreview(undefined)}
      onKeyDown={event => {
        if (disabled) return;
        const stars = Array.from(event.currentTarget.querySelectorAll("button"));
        const index = stars.indexOf(event.target as HTMLButtonElement);
        const next = event.key === "Home" ? 0 : event.key === "End" ? 4
          : ["ArrowRight", "ArrowUp"].includes(event.key) ? Math.min(4, index + 1)
          : ["ArrowLeft", "ArrowDown"].includes(event.key) ? Math.max(0, index - 1) : undefined;
        if (index < 0 || next === undefined) return;
        event.preventDefault();
        event.stopPropagation();
        stars[next].focus({ preventScroll: true });
        setPreview(next + 1);
      }}>
      {[1, 2, 3, 4, 5].map(n => (
        <Button type="button" size={compact ? "icon-xs" : "icon-sm"} variant="ghost"
          key={n} aria-disabled={disabled} aria-label={n + " 星"} aria-pressed={value === n}
          tabIndex={n === (value || 1) ? 0 : -1}
          className={cn("shrink rounded-sm hover:bg-transparent hover:text-current focus-visible:-outline-offset-2",
            compact ? "size-6" : "pointer-coarse:size-9")}
          onPointerEnter={event => { if (!disabled && event.pointerType === "mouse") setPreview(n); }}
          onClick={() => { setPreview(undefined); if (!disabled) onChange(value === n ? null : n); }}>
          <Star aria-hidden="true" className={compact ? "size-[15px]" : "size-4"}
            fill={(preview ?? Number(value)) >= n ? "currentColor" : "none"} />
        </Button>
      ))}
    </div>
  );
}

export function ProgressControl({ field, value, onChange, onCommit, disabled, compact }: Props & {
  onCommit?: (value: number | null) => Promise<boolean>;
  compact?: boolean;
}) {
  const [preview, setPreview] = useState<number>();
  const percent = typeof value === "number" ? value : null;
  async function apply(next: number | null) {
    if (disabled) return;
    if (onCommit) {
      try { await onCommit(next); } finally { setPreview(undefined); }
    } else onChange(next);
  }
  return <div className="group/percent flex min-w-0 flex-1 items-center gap-1"
    // 阻止外层可拖动卡片接管鼠标手势，滑杆自身的指针捕获继续工作。
    onMouseDown={event => event.preventDefault()}
    onKeyDownCapture={event => {
      if (disabled || !(event.target instanceof HTMLInputElement)) return;
      if (event.key === "Backspace" || event.key === "Delete") {
        event.preventDefault();
        event.stopPropagation();
        void apply(null);
      } else if (event.key === "Home" && percent === null) {
        event.preventDefault();
        event.stopPropagation();
        if (compact) void apply(0);
        else onChange(0);
      } else if (event.key === "Enter") {
        event.preventDefault();
        event.stopPropagation();
        void apply(preview ?? percent);
      }
    }}>
    <ProgressSlider label={field.name} value={preview ?? percent} readOnly={disabled}
      onValueChange={next => onCommit ? setPreview(next) : onChange(next)}
      onValueCommitted={onCommit ? (next, keyboard) => {
        if (keyboard && !compact) {
          setPreview(undefined);
          onChange(next);
        } else void apply(next);
      } : undefined} />
    <Button variant="ghost" size="icon-xs" aria-label={`清空${field.name}`} title="清空"
      disabled={disabled || (value == null && preview == null)}
      className={cn("text-muted-foreground", value == null && preview == null && "invisible",
        compact && "opacity-0 group-hover/percent:opacity-100 focus-visible:opacity-100 pointer-coarse:opacity-100")}
      onClick={() => void apply(null)}><X /></Button>
  </div>;
}

export function NumberStep({ label, direction, onStep }: {
  label: string;
  direction: -1 | 1;
  onStep: (step: number) => void;
}) {
  const Icon = direction > 0 ? Plus : Minus;
  return <Button variant="ghost" size="icon-xs" className="text-muted-foreground" tabIndex={-1}
    aria-label={`${direction > 0 ? "增加" : "减少"}${label}`}
    onPointerDown={event => event.preventDefault()}
    onClick={() => onStep(direction)}><Icon /></Button>;
}
