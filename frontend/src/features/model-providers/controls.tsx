import type { ReactNode } from "react";
import { MessageSquare, Music, Layers, ListOrdered, Boxes } from "@orbis/ui/icons";
import { Button } from "@orbis/ui/button";
import { Combobox } from "@orbis/ui/combobox";
import { Input } from "@orbis/ui/input";
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetDescription } from "@orbis/ui/sheet";
import { Search, X } from "../../shared/ui/icons";
import type { Kind } from "./api";

export const modelIcons = {
  llm: MessageSquare,
  asr: Music,
  embedding: Layers,
  rerank: ListOrdered,
} satisfies Record<Kind, typeof Layers>;

const abbreviations: Record<string, string> = {
  openai: "AI",
  anthropic: "A",
  gemini: "G",
  aliyun: "千问",
  tencent: "HY",
  ark: "豆包",
  moonshot: "K",
  nvidia: "NV",
  zhipu: "GLM",
  deepseek: "DS",
  huggingface: "HF",
  baidu: "千帆",
  minimax: "M",
  siliconflow: "SF",
};

export function ProviderIcon({ id }: { id: string }) {
  return (
    <span
      aria-hidden="true"
      className="inline-flex size-9 shrink-0 items-center justify-center rounded-xl bg-info text-xs font-semibold text-info-foreground"
    >
      {id === "custom" ? <Boxes size={19} /> : (abbreviations[id] ?? id.slice(0, 2).toUpperCase())}
    </span>
  );
}
export function Field({ title, children }: { title: string; children: ReactNode }) {
  return (
    <label className="grid min-w-0 gap-2 text-sm font-medium">
      {title}
      {children}
    </label>
  );
}
export function Picker({
  label,
  value,
  onChange,
  items,
  disabled,
  search,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  items: { value: string; label: string }[];
  disabled?: boolean;
  search?: boolean;
}) {
  return (
    <Combobox<string>
      label={label}
      className="w-full min-w-0"
      value={value}
      items={items}
      disabled={disabled}
      search={search ? { mode: "local", placement: "popup", placeholder: "搜索…" } : undefined}
      onValueChange={(v) => {
        if (v !== null) onChange(v);
      }}
    />
  );
}
export function Filter({
  label,
  value,
  onChange,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
}) {
  return (
    <div className="relative flex min-w-0 items-center">
      <Search aria-hidden="true" className="pointer-events-none absolute left-2.5 size-4 text-muted-foreground" />
      <Input
        className="px-8"
        aria-label={label}
        placeholder={label}
        value={value}
        onChange={(e) => onChange(e.target.value)}
      />
      {value && (
        <Button
          className="absolute right-1"
          type="button"
          aria-label="清空搜索"
          variant="ghost"
          size="icon-xs"
          onClick={() => onChange("")}
        >
          <X />
        </Button>
      )}
    </div>
  );
}
export function Drawer({
  title,
  description,
  close,
  children,
}: {
  title: string;
  description: string;
  close: () => void;
  children: ReactNode;
}) {
  return (
    <Sheet
      open
      onOpenChange={(open) => {
        if (!open) close();
      }}
    >
      <SheetContent className="data-[side=right]:w-full data-[side=right]:sm:max-w-lg gap-0">
        <SheetHeader className="border-b px-6 py-5">
          <SheetTitle>{title}</SheetTitle>
          <SheetDescription>{description}</SheetDescription>
        </SheetHeader>
        <div className="flex min-h-0 flex-1 flex-col overflow-y-auto p-6 text-sm">{children}</div>
      </SheetContent>
    </Sheet>
  );
}
