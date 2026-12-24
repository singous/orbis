import { useState } from "react";
import { Button } from "@orbis/ui/button";
import { Field, FieldError, FieldLabel } from "@orbis/ui/field";
import { Input } from "@orbis/ui/input";
import { Plus } from "@orbis/ui/icons";
import { Popover, anchorAt, type Anchor } from "./Popover";
import type { Field as SheetField } from "./model";

export function NewGroup({ field, disabled, onCreate, onError }: {
  field: SheetField;
  disabled: boolean;
  onCreate: (field: SheetField, label: string) => Promise<string>;
  onError: (error: unknown) => void;
}) {
  const [anchor, setAnchor] = useState<Anchor | null>(null);
  const [name, setName] = useState("");
  const [saving, setSaving] = useState(false);
  const label = name.trim();
  const duplicate = field.options.some(option => option.label === label);
  const blocked = disabled || saving || duplicate || !label;
  return <>
    <Button variant="ghost" size="sm" className="sheet-new-group sticky start-3 gap-2 text-sm font-normal text-muted-foreground" disabled={disabled}
      aria-haspopup="dialog" aria-expanded={Boolean(anchor)} onClick={event => { setName(""); setAnchor(anchorAt(event.currentTarget)); }}>
      <Plus className="size-4" />新建分组
    </Button>
    {anchor && <Popover anchor={anchor} label="新建分组" onClose={() => setAnchor(null)}>
      <form className="grid gap-3 p-1" onSubmit={async event => {
        event.preventDefault();
        if (blocked) return;
        setSaving(true);
        try {
          await onCreate(field, label);
          setAnchor(null);
        } catch (error) { onError(error); } finally { setSaving(false); }
      }}>
        <Field invalid={duplicate}>
          <FieldLabel>分组名称</FieldLabel>
          <Input autoFocus placeholder={field.name} value={name} disabled={saving} onChange={event => setName(event.currentTarget.value)} />
          <FieldError match={duplicate}>该分组已存在</FieldError>
        </Field>
        <div className="flex justify-end gap-2">
          <Button size="sm" variant="ghost" type="button" onClick={() => setAnchor(null)}>取消</Button>
          <Button size="sm" type="submit" disabled={blocked}>创建</Button>
        </div>
      </form>
    </Popover>}
  </>;
}
