import { useRef, type ComponentPropsWithoutRef, type ReactNode } from "react";
import { Button } from "../button";
import { cn } from "../cn";
import { Search, X } from "../icons";
import { InputGroup, InputGroupAddon, InputGroupInput } from "../input-group";

type SearchFieldProps = Omit<ComponentPropsWithoutRef<"input">, "value" | "defaultValue" | "onChange" | "type" | "children"> & {
  "aria-label": string;
  type?: "search" | "text";
  value: string;
  onValueChange: (value: string) => void;
  onClear?: () => void;
  inputClassName?: string;
  endAction?: ReactNode;
};

/** The page owns query timing, submission and IME events. Clearing keeps the input active. */
export function SearchField({
  className, inputClassName, value, onValueChange, onClear, endAction, type = "search", disabled, readOnly, ...input
}: SearchFieldProps) {
  const field = useRef<HTMLInputElement>(null);
  return (
    <InputGroup className={cn("gap-2 bg-background pe-1.5 transition-colors hover:border-ring/60", className)}>
      <InputGroupAddon aria-hidden="true"><Search size={15} /></InputGroupAddon>
      <InputGroupInput
        {...input}
        ref={field}
        type={type}
        value={value}
        disabled={disabled}
        readOnly={readOnly}
        onChange={event => onValueChange(event.currentTarget.value)}
        className={cn("[&::-webkit-search-cancel-button]:hidden", inputClassName)}
      />
      {value && !disabled && !readOnly ? (
        <Button
          type="button"
          variant="ghost"
          size="icon-xs"
          className="text-muted-foreground hover:text-foreground"
          aria-label="清空搜索"
          onClick={() => {
            onValueChange("");
            onClear?.();
            field.current?.focus();
          }}
        ><X aria-hidden="true" /></Button>
      ) : null}
      {endAction}
    </InputGroup>
  );
}
