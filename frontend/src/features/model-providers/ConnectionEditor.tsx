import { useState } from "react";
import { Button } from "@orbis/ui/button";
import { Input } from "@orbis/ui/input";
import { Checkbox } from "@orbis/ui/checkbox";
import { ArrowLeft, ChevronRight } from "../../shared/ui/icons";
import { Drawer, Field, Filter, Picker, ProviderIcon } from "./controls";
import type { Connection, Presets } from "./api";

export function ConnectionEditor({
  current,
  presets,
  close,
  save,
  busy,
  error,
}: {
  current?: Connection;
  presets: Presets;
  close: () => void;
  save: (body: Record<string, unknown>) => void;
  busy: boolean;
  error: string;
}) {
  const [provider, choose] = useState(current?.provider);
  const [filter, setFilter] = useState("");
  const preset = presets.providers.find((p) => p.id === provider);
  const [protocol, setProtocol] = useState(current?.protocol ?? "chat");
  const [address, setAddress] = useState(current?.base_url ?? "");
  const [enabled, setEnabled] = useState(current?.enabled ?? true);
  const changed = !!current && current.base_url !== address.trim().replace(/\/+$/, "");
  return (
    <Drawer
      title={current ? "编辑连接" : preset ? "配置连接" : "添加连接"}
      description={preset ? "连接下的模型共用此密钥。" : "选择供应商。中转站请选择「自定义」。"}
      close={close}
    >
      {!preset ? (
        <>
          <Filter label="搜索供应商" value={filter} onChange={setFilter} />
          <div className="mt-4 grid gap-1">
            {presets.providers
              .filter((p) => (p.name + " " + p.id).toLowerCase().includes(filter.toLowerCase()))
              .map((p) => (
                <Button
                  variant="ghost"
                  key={p.id}
                  className="h-auto justify-start gap-3 p-2"
                  onClick={() => {
                    choose(p.id);
                    setProtocol(p.protocol);
                    setAddress(p.base_url);
                  }}
                >
                  <ProviderIcon id={p.id} />
                  {p.name}
                  <ChevronRight className="ml-auto text-muted-foreground" />
                </Button>
              ))}
            {!presets.providers.some((p) => (p.name + " " + p.id).toLowerCase().includes(filter.toLowerCase())) && (
              <p className="py-6 text-center text-muted-foreground">未找到供应商</p>
            )}
          </div>
        </>
      ) : (
        <form
          className="grid gap-5"
          onSubmit={(e) => {
            e.preventDefault();
            const form = new FormData(e.currentTarget);
            const key = String(form.get("key")).trim();
            save({
              name: String(form.get("name")).trim(),
              provider: preset.id,
              base_url: address.trim(),
              protocol,
              enabled,
              ...(key ? { api_key: key } : {}),
              ...(current ? { expected_version: current.version } : {}),
            });
          }}
        >
          <div className="flex items-center gap-3">
            <ProviderIcon id={preset.id} />
            <strong>{preset.name}</strong>
            {!current && (
              <Button
                type="button"
                className="ml-auto"
                size="sm"
                variant="ghost"
                startIcon={<ArrowLeft />}
                onClick={() => choose(undefined)}
              >
                更换供应商
              </Button>
            )}
          </div>
          <Field title="连接名称">
            <Input
              name="name"
              required
              maxLength={160}
              placeholder="例如：团队主账号"
              defaultValue={current?.name ?? (preset.id === "custom" ? "" : preset.name)}
            />
          </Field>
          <Field title="API 地址">
            <Input
              type="url"
              name="base_url"
              required
              value={address}
              onChange={(e) => setAddress(e.target.value)}
              placeholder="https://api.example.com/v1"
            />
          </Field>
          <Field title="API Key">
            <Input
              name="key"
              required={!current || changed}
              type="password"
              autoComplete="new-password"
              placeholder={changed ? "更换地址需重新输入密钥" : current ? "留空保留已保存的密钥" : "输入 API Key"}
            />
          </Field>
          <Field title="默认协议">
            <Picker
              label="默认协议"
              search
              items={presets.protocols.map((p) => ({ value: p.id, label: p.name }))}
              value={protocol}
              onChange={setProtocol}
            />
          </Field>
          <label className="flex items-center gap-2">
            <Checkbox checked={enabled} onCheckedChange={(v) => setEnabled(!!v)} />
            启用连接
          </label>
          {current?.enabled && !enabled && (
            <p role="status" className="text-muted-foreground">
              停用后，该连接下的所有模型都将暂停接受新请求。
            </p>
          )}
          {error && (
            <p role="alert" className="text-destructive">
              {error}
            </p>
          )}
          <div className="flex justify-end gap-2 border-t pt-4">
            <Button variant="ghost" type="button" disabled={busy} onClick={close}>
              取消
            </Button>
            <Button disabled={busy} type="submit">
              {busy ? "正在保存…" : "保存连接"}
            </Button>
          </div>
        </form>
      )}
    </Drawer>
  );
}
