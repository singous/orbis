import { useRef, useState, type ComponentProps, type Ref } from "react";
import { ComboboxRoot, ComboboxContent, ComboboxInput, ComboboxItem, ComboboxList } from "@orbis/ui/combobox";
import { Input } from "@orbis/ui/input";
import { InheritedOverlayScope } from "@orbis/ui/portal";
import { emailSuggestions } from "./email";

type Props = {
  ref?: Ref<HTMLInputElement>;
  label: string;
  value: string;
  size: "xs" | "sm" | "default";
  variant?: ComponentProps<typeof Input>["variant"];
  className?: string;
  autoFocus?: boolean;
  initiallyTyping?: boolean;
  onChange: (value: string) => void;
  onPick?: (address: string, tab: boolean) => void;
  onBlur?: () => void;
};

export function EmailInput({ ref, label, value, size, variant, className, autoFocus, initiallyTyping, onChange, onPick, onBlur }: Props) {
  const [show, setShow] = useState(!!initiallyTyping);
  const [composing, setComposing] = useState(false);
  const highlighted = useRef<string | undefined>(undefined);
  const items = emailSuggestions(value);
  const open = show && !composing && items.length > 0;
  function pick(address: string, tab = false) {
    setShow(false);
    highlighted.current = undefined;
    onChange(address);
    onPick?.(address, tab);
  }
  return (
    <ComboboxRoot<string>
      items={items} filter={null} inputValue={value} value={null} autoComplete="off"
      open={open} openOnInputClick={false} modal={false}
      onOpenChange={setShow}
      onItemHighlighted={(address, details) => {
        highlighted.current = details.reason === "keyboard" ? address : undefined;
      }}
      onInputValueChange={(text, details) => {
        // 关闭菜单时 Combobox 也会触发 input-clear。用户删空内容会走 input-change。
        if (details.reason !== "input-change") return;
        highlighted.current = undefined;
        setShow(true);
        onChange(text);
      }}
      onValueChange={address => { if (address) pick(address); }}
    >
      <ComboboxInput
        ref={ref} aria-label={label} autoFocus={autoFocus} type="email" inputMode="email"
        autoCapitalize="none" spellCheck={false} maxLength={8192}
        render={<Input variant={variant} size={size} className={className} placeholder="name@example.com" />}
        onCompositionStart={() => setComposing(true)}
        onCompositionEnd={() => setComposing(false)}
        onKeyDown={event => {
          // 原生邮箱输入不支持 setSelectionRange，Home / End 交给浏览器。
          if (event.nativeEvent.isComposing || event.key === "Home" || event.key === "End") {
            event.preventBaseUIHandler();
            return;
          }
          if (!open) return;
          if (event.key === "Escape") {
            event.preventDefault();
            event.stopPropagation();
            event.preventBaseUIHandler();
            setShow(false);
          }
          if (event.key === "Tab" && !event.shiftKey && highlighted.current && items.includes(highlighted.current)) {
            event.preventBaseUIHandler();
            if (onPick) {
              event.preventDefault();
              event.stopPropagation();
            }
            pick(highlighted.current, true);
          }
        }}
        onBlur={onBlur}
      />
      <InheritedOverlayScope>
        <ComboboxContent size="sm" aria-label="邮箱后缀" className="w-[clamp(14rem,var(--anchor-width),20rem)] grid-rows-[minmax(0,1fr)] rounded-lg border border-border p-1">
          <ComboboxList className="max-h-42 p-0 pointer-coarse:max-h-45">
            {items.map(address => {
              const at = address.indexOf("@");
              return <ComboboxItem key={address} value={address} aria-label={address}
                className="min-h-7 gap-0 rounded-md px-2 py-1 text-[13px] leading-5 pointer-coarse:min-h-9">
                <span className="truncate text-muted-foreground">{address.slice(0, at)}</span>
                <span className="shrink-0 font-medium">{address.slice(at)}</span>
              </ComboboxItem>;
            })}
          </ComboboxList>
        </ComboboxContent>
      </InheritedOverlayScope>
    </ComboboxRoot>
  );
}
