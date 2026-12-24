import { Input } from "@orbis/ui/input";
import { Textarea } from "@orbis/ui/textarea";
import "./grid.css";
import { cn } from "@orbis/ui/cn";
import { sheetActionClassName, sheetMutedClassName } from "./sheet-chrome";
import { reportError } from "../../shared/api/request-feedback";
import {
  CalendarDays,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Plus,
} from "@orbis/ui/icons";
import { useLayoutEffect, useRef, useState } from "react";
import type { AuthRequestOptions } from "../../shared/auth/use-auth-request";
import { Button } from "@orbis/ui/button";
import { ComboboxRoot, ComboboxEmpty, ComboboxInput, ComboboxItem, ComboboxList } from "@orbis/ui/combobox";
import { CellValue, OptionBadge, PersonChip, ValueEditor } from "./Cell";
import type { Field, Value } from "./model";
import { EmailInput } from "./EmailInput";
import { cellEditorKind } from "./cell-editor-kind";
import { NumberStep, ProgressControl, RatingControl } from "./CellControls";
import { Popover, anchorAt, type Anchor } from "./Popover";

const inlineInputClassName = "sheet-inline-input h-full min-h-0 w-full resize-none rounded-none border-0 bg-transparent px-0 py-0 shadow-none focus-visible:ring-0 dark:bg-transparent";
const BUSINESS_TIMEZONE_OFFSET_MS = 8 * 60 * 60 * 1000;

export type CellNavigation = "next" | "previous" | "down" | "up";
export function CellEditor({
  field,
  value,
  initial,
  auth,
  onChange,
  onCommit,
  onCancel,
  onCreateOption,
}: {
  field: Field;
  value: Value;
  initial?: string;
  auth: AuthRequestOptions;
  onChange: (value: Value) => void;
  onCommit: (value?: Value, navigation?: CellNavigation) => Promise<boolean>;
  onCancel: () => void;
  onCreateOption?: (label: string) => Promise<string>;
}) {
  const host = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement | HTMLTextAreaElement>(null);
  const keyboardOption = useRef<string | undefined>(undefined);
  const control = cellEditorKind(field.kind);
  const choosing = ["choice", "file", "datetime", "rating", "progress"].includes(control);
  const [anchor, setAnchor] = useState<Anchor | null>(null);
  const [search, setSearch] = useState(initial ?? ""),
    [creating, setCreating] = useState(false);
  useLayoutEffect(() => {
    if (choosing) setAnchor(anchorAt(host.current!));
    else {
      input.current?.focus();
      if (initial === undefined) input.current?.select();
    }
  }, []);
  const commit = (next?: Value, navigation?: CellNavigation) =>
    onCommit(next, navigation);
  function step(direction: number) {
    const current = Number(value);
    if (Number.isFinite(current)) {
      // 加减整数时保留原值的小数精度，避免例如 1.2 - 1 显示为一串小数。
      const [coefficient, exponent = "0"] = String(current).split("e");
      const decimals = Math.max(0, (coefficient.split(".")[1]?.length ?? 0) - Number(exponent));
      onChange(Number((current + direction).toFixed(Math.min(decimals, 100))));
    }
    input.current?.focus({ preventScroll: true });
  }
  function key(event: React.KeyboardEvent) {
    if (event.nativeEvent.isComposing) return;
    if (control === "number" && (event.key === "ArrowUp" || event.key === "ArrowDown")) {
      event.preventDefault();
      step(event.key === "ArrowUp" ? 1 : -1);
      return;
    }
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      onCancel();
    }
    if (event.key === "Enter" && event.shiftKey && field.kind === "text")
      return;
    if (event.key === "Enter" || event.key === "Tab") {
      event.preventDefault();
      event.stopPropagation();
      void commit(
        undefined,
        event.key === "Tab"
          ? event.shiftKey
            ? "previous"
            : "next"
          : event.shiftKey
            ? "up"
            : "down",
      );
    }
  }
  const options = field.options.filter((option) =>
    option.label.toLocaleLowerCase().includes(search.toLocaleLowerCase()),
  );
  const multiple = field.kind === "multi_select" || field.kind === "person";
  function choose(id: string) {
    if (!multiple) {
      void commit(id || null);
      return;
    }
    const ids = new Set(Array.isArray(value) ? value : []);
    if (ids.has(id)) ids.delete(id);
    else ids.add(id);
    onChange([...ids]);
  }
  if (control === "readonly") return <CellValue field={field} value={value} />;
  if (control === "checkbox") return <ValueEditor field={field} value={value} onChange={next => void commit(next)} autoFocus />;
  return (
    <div
      className="sheet-inline-editor"
      ref={host}
      onPointerDown={(e) => e.stopPropagation()}
      onKeyDown={key}
    >
      {choosing ? (
        <>
          <div className="sheet-inline-value">
            <CellValue field={field} value={value} />
            {value == null && (
              <span className={sheetMutedClassName}>
                {field.kind === "datetime" ? "请选择日期" : "请选择"}
              </span>
            )}
          </div>
          <Button variant="ghost" size="icon-xs"
            className="sheet-cell-picker rounded-[4px] border-0 border-current bg-transparent text-(--muted-foreground) hover:bg-(--accent) focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring"
            aria-label={`选择${field.name}`}
            onClick={() => setAnchor(anchorAt(host.current!))}
          >
            {field.kind === "datetime" ? (
              <CalendarDays size={15} />
            ) : (
              <ChevronDown size={14} />
            )}
          </Button>
        </>
      ) : (
        <>
          {field.kind === "text" ? (
            <Textarea
              ref={(node) => {
                input.current = node;
              }}
              rows={1} size="xs"
              className={inlineInputClassName}
              aria-label={field.name}
              value={String(value ?? "")}
              onChange={(e) => onChange(e.target.value)}
              onBlur={() => void commit()}
            />
          ) : field.kind === "email" ? (
            <EmailInput
              ref={node => { input.current = node; }}
              size="xs" className={inlineInputClassName} label={field.name}
              value={String(value ?? "")} initiallyTyping={initial !== undefined}
              onChange={address => onChange(address || null)} onBlur={() => void commit()}
              onPick={(address, tab) => void commit(address, tab ? "next" : undefined)}
            />
          ) : (
            <>
              {control === "number" && <NumberStep label={field.name} direction={-1} onStep={step} />}
              <Input
                ref={node => { input.current = node; }}
                size="xs"
                className={cn(inlineInputClassName, control === "number" && "sheet-number-input text-center tabular-nums [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none")}
                aria-label={field.name}
                value={String(value ?? "")}
                type={control === "number" ? "number" : field.kind === "phone" ? "tel" : field.kind === "url" ? "url" : "text"}
                step={control === "number" ? "any" : undefined}
                inputMode={control === "number" ? "decimal" : undefined}
                onChange={e => onChange(e.target.value)}
                onBlur={() => void commit()}
              />
              {control === "number" && <NumberStep label={field.name} direction={1} onStep={step} />}
            </>
          )}
        </>
      )}
      {anchor && choosing && (
        <Popover
          anchor={anchor}
          anchorElement={host.current}
          onEscape={onCancel}
          onTab={(backward) => {
            void commit(undefined, backward ? "previous" : "next");
          }}
          label={`${field.name}选择`}
          className={cn("sheet-cell-picker-popover w-56 gap-1 rounded-lg p-1.5 text-[13px] leading-[18px] pointer-coarse:w-64",
            control === "datetime" && "w-62 p-2 pointer-coarse:w-[min(19rem,100vw-1rem)]",
            control === "rating" && "w-fit pointer-coarse:w-fit",
            control === "progress" && "w-52 px-2",
            control === "file" && "w-60")}
          onClose={() => {
            if (!creating) void commit();
          }}
        >
          {control === "progress" ? (
            <ProgressControl field={field} value={value} onChange={onChange} onCommit={commit} />
          ) : control === "rating" ? (
            <RatingControl field={field} value={value} onChange={next => void commit(next)} />
          ) : control === "datetime" ? (
            <DatePicker
              value={typeof value === "number" ? value : null}
              includeTime={field.include_time}
              onChoose={(next) => void commit(next)}
            />
          ) : control === "file" ? (
            <ValueEditor
              field={field}
              value={value}
              auth={auth}
              onChange={onChange}
              onCommit={() => void commit()}
            />
          ) : (
            <>
              <ComboboxRoot<string, boolean>
                inline
                open
                multiple={multiple}
                items={field.options.map(option => option.id)}
                filteredItems={options.map(option => option.id)}
                inputValue={search}
                value={multiple ? (Array.isArray(value) ? value : []) : (typeof value === "string" ? value : null)}
                onInputValueChange={(next, details) => {
                  if (details.reason === "input-change") {
                    keyboardOption.current = undefined;
                    setSearch(next);
                  }
                }}
                onOpenChange={(open, details) => {
                  if (!open) details.cancel();
                }}
                onItemHighlighted={(id, details) => {
                  keyboardOption.current = details.reason === "keyboard" ? id : undefined;
                }}
                onValueChange={next => {
                  if (Array.isArray(next)) onChange(next);
                  else if (next != null) void commit(next);
                }}
              >
                <ComboboxInput
                  autoFocus
                  data-sheet-inline-combobox
                  className="mb-1 h-7 rounded-md px-2 py-0 text-[13px] md:text-[13px] pointer-coarse:min-h-9"
                  aria-label={`搜索${field.name}选项`}
                  placeholder={onCreateOption ? "可搜索或新建选项" : "搜索选项"}
                  onKeyDown={event => {
                    if (event.nativeEvent.isComposing) {
                      event.preventBaseUIHandler();
                      return;
                    }
                    // 表格支持用 Space 选择，或在未使用方向键时用 Enter 选择首个匹配项。
                    const active = event.currentTarget.hasAttribute("aria-activedescendant") ? keyboardOption.current : undefined;
                    const id = event.key === " " ? active : event.key === "Enter" && active === undefined ? options[0]?.id : undefined;
                    if (id === undefined) return;
                    event.preventDefault();
                    event.preventBaseUIHandler();
                    choose(id);
                  }}
                />
                <ComboboxEmpty>没有匹配的选项</ComboboxEmpty>
                <ComboboxList className="max-h-48 p-0" aria-label={`${field.name}选项`}>
                  {options.map(option => (
                    <ComboboxItem key={option.id} value={option.id} className="min-h-7 rounded-md px-2 py-1 text-[13px] leading-[18px] pointer-coarse:min-h-9">
                      {field.kind === "person" ? (
                        <PersonChip id={option.id} label={option.label} />
                      ) : (
                        <OptionBadge {...option} />
                      )}
                    </ComboboxItem>
                  ))}
                </ComboboxList>
              </ComboboxRoot>
              {onCreateOption &&
                search.trim() &&
                !field.options.some((o) => o.label === search.trim()) && (
                  <Button className={sheetActionClassName}
                    size="sm"
                    disabled={creating}
                    onClick={async () => {
                      setCreating(true);

                      try {
                        const id = await onCreateOption(search.trim());
                        setSearch("");
                        choose(id);
                      } catch (e) { reportError(e);
                      } finally {
                        setCreating(false);
                      }
                    }} variant="ghost"
                  >
                    <Plus size={14} />
                    新建选项「{search.trim()}」
                  </Button>
                )}
              {(value != null || multiple) && <div className="flex items-center justify-between gap-1 border-t border-border pt-1">
                {value != null && <Button className="text-muted-foreground pointer-coarse:h-9" size="xs" onClick={() => void commit(null)} variant="ghost">
                  清空
                </Button>}
                {multiple && <Button className="ms-auto pointer-coarse:h-9" size="xs" onClick={() => void commit()} variant="secondary">
                  完成
                </Button>}
              </div>}
            </>
          )}
        </Popover>
      )}
    </div>
  );
}

function DatePicker({
  value,
  includeTime,
  onChoose,
}: {
  value: number | null;
  includeTime?: boolean;
  onChoose: (value: Value) => void;
}) {
  const current = new Date((value ?? Date.now()) + BUSINESS_TIMEZONE_OFFSET_MS);
  const [month, setMonth] = useState(
    () =>
      new Date(Date.UTC(current.getUTCFullYear(), current.getUTCMonth(), 1)),
  );
  const time = useRef<HTMLInputElement>(null);
  const year = month.getUTCFullYear(),
    index = month.getUTCMonth();
  const offset = (month.getUTCDay() + 6) % 7;
  const days = Array.from(
    { length: 42 },
    (_, i) => new Date(Date.UTC(year, index, i - offset + 1)),
  );
  function pick(day: Date) {
    onChoose(
      Date.parse(
        `${day.toISOString().slice(0, 10)}T${time.current?.value || "00:00"}:00+08:00`,
      ),
    );
  }
  return (
    <div className="sheet-date-picker">
      <header className="flex items-center justify-between">
        <Button className={cn(sheetActionClassName, "pointer-coarse:size-9")}
          size="icon-xs"
          aria-label="上个月"
          onClick={() => setMonth(new Date(Date.UTC(year, index - 1, 1)))} variant="ghost"
        >
          <ChevronLeft size={16} />
        </Button>
        <strong>
          {year} 年 {index + 1} 月
        </strong>
        <Button className={cn(sheetActionClassName, "pointer-coarse:size-9")}
          size="icon-xs"
          aria-label="下个月"
          onClick={() => setMonth(new Date(Date.UTC(year, index + 1, 1)))} variant="ghost"
        >
          <ChevronRight size={16} />
        </Button>
      </header>
      <div className="grid grid-cols-7 gap-0.5 text-center text-xs">
        {["一", "二", "三", "四", "五", "六", "日"].map((day) => (
          <span className="py-1 text-muted-foreground" key={day}>{day}</span>
        ))}
        {days.map((day) => (
          <Button variant="ghost" size="sm"
            key={day.toISOString()}
            aria-label={day.toISOString().slice(0, 10)}
            aria-pressed={
              value != null &&
              day.toISOString().slice(0, 10) ===
                current.toISOString().slice(0, 10)
            }
            className={cn("h-[26px] min-w-0 rounded-md p-0 text-xs tabular-nums hover:bg-(--accent) aria-pressed:bg-primary aria-pressed:text-primary-foreground focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring pointer-coarse:h-9", day.getUTCMonth() !== index && "text-[12px] text-(--muted-foreground)")}
            onClick={() => pick(day)}
          >
            {day.getUTCDate()}
          </Button>
        ))}
      </div>
      {includeTime && (
        <Input
          type="time" size="sm" className="mt-1 pointer-coarse:h-9"
          aria-label="时间"
          ref={time}
          defaultValue={current.toISOString().slice(11, 16)}
          onKeyDown={event => {
            if (event.key === "Enter" && !event.nativeEvent.isComposing) {
              event.preventDefault();
              pick(current);
            }
          }}
        />
      )}
      <footer className="mt-1 flex items-center justify-between border-t border-border pt-1">
        <Button className={cn(sheetActionClassName, "pointer-coarse:h-9")}
          size="xs"
          onClick={() =>
            pick(new Date(Date.now() + BUSINESS_TIMEZONE_OFFSET_MS))
          } variant="ghost"
        >
          今天
        </Button>
        <Button className={cn(sheetActionClassName, "text-muted-foreground pointer-coarse:h-9")} size="xs" onClick={() => onChoose(null)} variant="ghost">
          清空日期
        </Button>
      </footer>
    </div>
  );
}
