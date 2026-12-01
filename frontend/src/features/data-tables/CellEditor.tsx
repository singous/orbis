import { Button } from "@orbis/ui/button";
import { Checkbox } from "@orbis/ui/checkbox";
import { Input } from "@orbis/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "@orbis/ui/popover";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@orbis/ui/select";
import { useEffect, useRef, useState, type FocusEvent } from "react";
import { cellText, type CellValue, type TableField } from "./model";

const UTC8_MS = 8 * 60 * 60 * 1000;
function inputText(field: TableField, value: CellValue | undefined) {
  if (value == null) return "";
  return field.kind === "datetime"
    ? new Date(Number(value) + UTC8_MS).toISOString().slice(0, 16)
    : String(value);
}
type CellValueProps = {
  field: TableField;
  value: CellValue | undefined;
  onChange: (value: CellValue) => void;
  // The table schedules autosave on change. A flush asks it to save the staged edits now.
  onFlush?: () => void;
};

function SingleChoiceCell({ field, value, onChange, onFlush }: CellValueProps) {
  const popup = useRef<HTMLDivElement>(null);
  const items = [{ value: "", label: "未选择" }, ...field.options.map(option => ({ value: option.id, label: option.label }))];
  function flushOnExit(event: FocusEvent<HTMLDivElement>) {
    const target = event.relatedTarget;
    if (target instanceof Node && (event.currentTarget.contains(target) || popup.current?.contains(target))) return;
    onFlush?.();
  }
  return <div className="w-full min-w-0" onBlur={flushOnExit}>
    <Select items={items} value={String(value ?? "")} onValueChange={next => onChange(next || null)}>
      <SelectTrigger data-cell-control="" size="sm" className="w-full" aria-label={field.name}><SelectValue /></SelectTrigger>
      <SelectContent ref={popup} size="sm">
        {items.map(item => <SelectItem key={item.value} value={item.value}>{item.label}</SelectItem>)}
      </SelectContent>
    </Select>
  </div>;
}

function MultipleChoiceCell({ field, value, onChange, onFlush }: CellValueProps) {
  const [open, setOpen] = useState(false);
  const selected = Array.isArray(value) ? value : [];
  return <Popover open={open} onOpenChange={setOpen}>
    <PopoverTrigger render={<Button variant="ghost" size="sm" />} data-cell-control="" aria-label={field.name} className="w-full min-w-0 justify-start">
      <span className="truncate">{cellText(field, value) || "选择标签"}</span>
    </PopoverTrigger>
    <PopoverContent size="sm" align="start" aria-label={field.name} className="w-max min-w-40 max-w-(--available-width)">
      {field.options.map(option => (
        <label key={option.id} className="flex items-center gap-2">
          <Checkbox
            checked={selected.includes(option.id)}
            aria-label={option.label}
            onCheckedChange={checked => onChange(checked ? [...selected, option.id] : selected.filter(id => id !== option.id))}
          />
          {option.label}
        </label>
      ))}
      <Button size="sm" onClick={() => {
        onFlush?.();
        setOpen(false);
      }}>完成</Button>
    </PopoverContent>
  </Popover>;
}

export function CellEditor({
  field,
  value,
  readOnly,
  onChange,
  onFlush,
  enterKeyOwner = "cell",
}: CellValueProps & { readOnly: boolean; enterKeyOwner?: "cell" | "grid" }) {
  const [text, setText] = useState(() => inputText(field, value));
  const focused = useRef(false);
  useEffect(() => {
    if (!focused.current) setText(inputText(field, value));
  }, [field.kind, value]);
  if (readOnly)
    return (
      <span className="dt-cell-value block overflow-hidden text-ellipsis whitespace-nowrap">{cellText(field, value) || "—"}</span>
    );
  if (field.kind === "checkbox")
    return (
      <Checkbox data-cell-control="" aria-label={field.name} checked={Boolean(value)} onCheckedChange={onChange} onBlur={onFlush} />
    );
  if (field.kind === "select") return <SingleChoiceCell field={field} value={value} onChange={onChange} onFlush={onFlush} />;
  if (field.kind === "multi_select") return <MultipleChoiceCell field={field} value={value} onChange={onChange} onFlush={onFlush} />;
  return (
    <Input
      data-cell-control=""
      aria-label={field.name}
      type={
        field.kind === "datetime"
          ? "datetime-local"
          : field.kind === "number"
            ? "number"
            : field.kind === "url"
              ? "url"
              : "text"
      }
      value={text}
      maxLength={8192}
      onFocus={() => {
        focused.current = true;
      }}
      onBlur={() => {
        focused.current = false;
        onFlush?.();
      }}
      onChange={(event) => {
        const raw = event.target.value;
        setText(raw);
        if (!raw) onChange(null);
        else if (field.kind === "number") {
          const number = Number(raw);
          if (Number.isFinite(number)) onChange(number);
        } else if (field.kind === "datetime") {
          const date = new Date(raw + "+08:00").getTime();
          if (Number.isFinite(date)) onChange(date);
        } else onChange(raw);
      }}
      onKeyDown={(event) => {
        if (event.key === "Enter" && !event.nativeEvent.isComposing && enterKeyOwner === "cell") {
          event.preventDefault();
          onFlush?.();
        }
      }}
    />
  );
}
