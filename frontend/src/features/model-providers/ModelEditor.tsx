import { useState } from "react";
import { Button } from "@orbis/ui/button";
import { Checkbox } from "@orbis/ui/checkbox";
import { Input } from "@orbis/ui/input";
import { Badge } from "@orbis/ui/badge";
import { RotateCcw } from "../../shared/ui/icons";
import {
  kinds,
  sizes,
  features,
  type Capabilities,
  type Model,
  type Presets,
  type Connection,
  type Kind,
  type Feature,
  type Inventory,
} from "./api";
import { Drawer, Field, Picker, Filter } from "./controls";

type EditProps = {
  current?: Model;
  conn: Connection;
  presets: Presets;
  inventory: Inventory;
  busy: boolean;
  error: string;
  save: (body: Record<string, unknown>) => void;
  close: () => void;
};

export function ModelEditor({ current, conn, presets, inventory, busy, error, save, close }: EditProps) {
  const entries = presets.catalog.filter((v) => v.provider === conn.provider);
  const [remote, setRemote] = useState(current?.remote_id ?? "");
  const [protocol, setProtocol] = useState(current?.protocol ?? "");
  const [kind, setKind] = useState<Kind>(
    current?.kind ?? presets.protocols.find((p) => p.id === conn.protocol)!.kind,
  );
  const [enabled, setEnabled] = useState(current?.enabled ?? true);
  const [overrides, setOverrides] = useState<Capabilities>(current?.overrides ?? {});
  const entry = entries.find(
    (v) => v.remote_id === remote.trim() && presets.protocols.find((p) => p.id === v.protocol)?.kind === kind,
  );
  const baseline = current?.baseline ?? entry?.capabilities ?? {};
  const protocols = presets.protocols.filter((p) => p.kind === kind);
  const effective = protocol || conn.protocol;
  const inherited = protocols.find((p) => p.id === conn.protocol);
  const detections = inventory.detections.filter((d) => d.model_id === current?.id);
  const selectRemote = (value: string) => {
    setRemote(value);
    const found = entries.find((v) => v.remote_id === value.trim());
    if (found) {
      const type = presets.protocols.find((p) => p.id === found.protocol)!.kind;
      if (type !== kind) setOverrides({});
      setKind(type);
      setProtocol(found.protocol === conn.protocol ? "" : found.protocol);
    }
  };
  function override(field: keyof Capabilities, value: number | boolean | undefined) {
    const next = { ...overrides, [field]: value };
    if (value === undefined) delete next[field];
    setOverrides(next);
  }
  return (
    <Drawer title={current ? "编辑模型" : "添加模型"} description={conn.name} close={close}>
      <form
        className="grid gap-5"
        onSubmit={(e) => {
          e.preventDefault();
          const form = new FormData(e.currentTarget);
          save({
            connection_id: conn.id,
            remote_id: remote.trim(),
            name: String(form.get("name")).trim() || remote.trim(),
            kind,
            protocol,
            enabled,
            overrides,
            ...(current ? { expected_version: current.version } : {}),
          });
        }}
      >
        {!current && entries.length > 0 && (
          <Field title="内置目录">
            <Picker
              label="内置目录"
              search
              value={entry?.remote_id ?? "_manual"}
              items={[
                { value: "_manual", label: "手动输入" },
                ...entries.map((e) => ({ value: e.remote_id, label: e.remote_id })),
              ]}
              onChange={(v) => selectRemote(v === "_manual" ? "" : v)}
            />
          </Field>
        )}
        <Field title="模型 ID">
          <Input
            value={remote}
            required
            maxLength={256}
            disabled={!!current}
            placeholder="填写实际请求使用的模型 ID"
            onChange={(e) => selectRemote(e.target.value)}
          />
        </Field>
        <Field title="显示名称">
          <Input
            name="name"
            maxLength={256}
            defaultValue={current?.name}
            placeholder={remote || "默认使用模型 ID"}
          />
        </Field>
        <Field title="模型类型">
          <Picker
            label="模型类型"
            value={kind}
            disabled={!!current}
            items={Object.entries(kinds).map(([value, label]) => ({ value, label }))}
            onChange={(v) => {
              const next = v as Kind;
              if (next === kind) return;
              setOverrides({});
              setKind(next);
              setProtocol(
                presets.protocols.find((p) => p.id === conn.protocol)?.kind === next
                  ? ""
                  : presets.protocols.find((p) => p.kind === next)!.id,
              );
            }}
          />
        </Field>
        <Field title="接口协议">
          <Picker
            label="接口协议"
            value={protocol || "_inherit"}
            items={[
              ...(inherited ? [{ value: "_inherit", label: "继承 · " + inherited.name }] : []),
              ...protocols.map((p) => ({ value: p.id, label: p.name })),
            ]}
            onChange={(v) => setProtocol(v === "_inherit" ? "" : v)}
          />
        </Field>
        <label className="flex items-center gap-2">
          <Checkbox checked={enabled} onCheckedChange={(v) => setEnabled(!!v)} />
          启用模型
        </label>
        {current?.enabled && !enabled && inventory.defaults.some((d) => d.model_id === current.id) && (
          <p role="status" className="text-muted-foreground">
            这是工作空间默认模型。停用后，依赖它的请求将暂停。
          </p>
        )}
        {kind !== "asr" && (
          <div className="grid gap-4 border-t pt-5">
            <div className="flex items-center justify-between">
              <h3 className="font-semibold">模型能力</h3>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                startIcon={<RotateCcw />}
                disabled={!Object.keys(overrides).length}
                onClick={() => setOverrides({})}
              >
                全部恢复默认
              </Button>
            </div>
            {(Object.keys(sizes) as (keyof typeof sizes)[])
              .filter(
                (k) =>
                  k === "context_window" ||
                  (k === "dimensions" && kind === "embedding") ||
                  (k === "max_output" && kind === "llm"),
              )
              .map((k) => (
                <div key={k} className="flex items-center gap-2">
                  <label htmlFor={k} className="flex-1">
                    {sizes[k]}
                  </label>
                  <Input
                    id={k}
                    className="w-40"
                    type="number"
                    min={1}
                    max={1073741824}
                    placeholder={baseline[k] !== undefined ? "默认 " + baseline[k] : "未知"}
                    value={overrides[k] ?? ""}
                    onChange={(e) => override(k, e.target.value === "" ? undefined : Number(e.target.value))}
                  />
                  <Button
                    type="button"
                    aria-label={"恢复默认" + sizes[k]}
                    size="icon-sm"
                    variant="ghost"
                    disabled={overrides[k] === undefined}
                    onClick={() => override(k, undefined)}
                  >
                    <RotateCcw />
                  </Button>
                </div>
              ))}
            {(Object.keys(features) as Feature[])
              .filter((k) => kind === "llm" || (kind === "embedding" && k === "vision"))
              .map((k) => {
                const detected = detections.find((d) => d.feature === k);
                const status = baseline[k] === undefined ? "未知" : baseline[k] ? "支持" : "不支持";
                return (
                  <div key={k} className="flex flex-wrap items-center justify-between gap-2">
                    <span>{features[k]}</span>
                    {detected && effective === (current?.protocol || conn.protocol) && (
                      <Badge variant="info">已检测支持</Badge>
                    )}
                    <div className="ml-auto w-48">
                      <Picker
                        label={features[k]}
                        value={String(overrides[k] ?? "inherit")}
                        items={[
                          { value: "inherit", label: "默认 · " + status },
                          { value: "true", label: "支持" },
                          { value: "false", label: "不支持" },
                        ]}
                        onChange={(v) => override(k, v === "inherit" ? undefined : v === "true")}
                      />
                    </div>
                  </div>
                );
              })}
          </div>
        )}
        {error && (
          <p role="alert" className="text-destructive">
            {error}
          </p>
        )}
        <div className="flex justify-end gap-2 border-t pt-4">
          <Button type="button" variant="ghost" onClick={close} disabled={busy}>
            取消
          </Button>
          <Button type="submit" disabled={busy || !remote.trim()}>
            {busy ? "正在保存…" : "保存模型"}
          </Button>
        </div>
      </form>
    </Drawer>
  );
}

export function Discovery({
  ids,
  conn,
  presets,
  inventory,
  save,
  close,
  busy,
  error,
}: EditProps & { ids: string[] }) {
  const [filter, setFilter] = useState("");
  const [chosen, setChosen] = useState<string[]>([]);
  const selected = new Set(chosen);
  const existing = new Set(inventory.models.filter((m) => m.connection_id === conn.id).map((m) => m.remote_id));
  const entries = new Map(
    presets.catalog.filter((e) => e.provider === conn.provider).map((e) => [e.remote_id, e.protocol]),
  );
  const [unknown, setUnknown] = useState(conn.protocol);
  const visible = ids.filter((id) => id.toLowerCase().includes(filter.toLowerCase()));
  return (
    <Drawer title="获取模型" description={conn.name} close={close}>
      <div className="grid gap-3 pb-3">
        <Filter label="搜索模型 ID" value={filter} onChange={setFilter} />
        <Field title="未收录模型的协议">
          <Picker
            label="未收录模型的协议"
            search
            items={presets.protocols.map((p) => ({ value: p.id, label: p.name }))}
            value={unknown}
            onChange={setUnknown}
          />
        </Field>
      </div>
      <div className="flex-1 overflow-y-auto">
        {visible.map((id) => {
          const p = entries.get(id) ?? unknown;
          const kind = presets.protocols.find((item) => item.id === p)!.kind;
          return (
            <label key={id} className="flex items-center gap-3 border-b py-3">
              <Checkbox
                disabled={existing.has(id) || (!selected.has(id) && selected.size >= 200)}
                checked={existing.has(id) || selected.has(id)}
                onCheckedChange={(v) => setChosen(v ? [...chosen, id] : chosen.filter((s) => s !== id))}
              />
              <span className="min-w-0 flex-1 break-all">{id}</span>
              <span className="text-xs text-muted-foreground">{existing.has(id) ? "已添加" : kinds[kind]}</span>
            </label>
          );
        })}
        {!visible.length && <p className="my-6 text-muted-foreground">没有匹配的模型，可返回手动添加。</p>}
      </div>
      {error && (
        <p className="text-destructive" role="alert">
          {error}
        </p>
      )}
      <Button
        className="mt-4"
        disabled={busy || !selected.size}
        onClick={() =>
          save({
            items: chosen.map((id) => {
              const p = entries.get(id) ?? unknown;
              return {
                connection_id: conn.id,
                remote_id: id,
                name: id,
                protocol: p === conn.protocol ? "" : p,
                kind: presets.protocols.find((item) => item.id === p)!.kind,
                enabled: true,
                overrides: {},
              };
            }),
          })
        }
      >
        添加已选模型（{chosen.length}）
      </Button>
    </Drawer>
  );
}
