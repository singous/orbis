import { useEffect, useRef, useState } from "react";
import { useStore } from "zustand";
import { useQueryClient } from "@tanstack/react-query";
import { ChartNoAxesColumn, Link2, Boxes } from "@orbis/ui/icons";
import { Button } from "@orbis/ui/button";
import { Badge } from "@orbis/ui/badge";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@orbis/ui/tabs";
import { Plus, Settings2, Trash2, Pencil, RefreshCw, Check } from "../../shared/ui/icons";
import { PageContainer } from "../../shared/ui/PageContainer";
import { LoadingState } from "../../shared/ui/LoadingState";
import { authStore, getAuthSessionKey } from "../../shared/auth/auth-store";
import { useAuthRequest } from "../../shared/auth/use-auth-request";
import { ApiError } from "../../shared/api/api-client";
import { WorkspaceShell } from "../workspace/WorkspaceShell";
import { canManageModels } from "../workspace/capabilities";
import {
  request,
  checkModel,
  useModelsQuery,
  features,
  modelBody,
  type Inventory,
  type Presets,
  type Model,
  type Connection,
  type Kind,
  type TestResult,
} from "./api";
import { Filter, Picker, ProviderIcon } from "./controls";
import { Defaults, Disable, Remove, Probe } from "./ModelDialogs";
import { ConnectionEditor } from "./ConnectionEditor";
import { ModelEditor, Discovery } from "./ModelEditor";
import { ModelRows } from "./ModelRows";
import { Usage } from "./Usage";

type Panel =
  | { type: "connection"; value?: Connection }
  | { type: "model"; connection: Connection; value?: Model }
  | { type: "discover"; connection: Connection; ids: string[] }
  | { type: "defaults" }
  | { type: "disable"; value: Model }
  | { type: "remove"; value: Model | Connection }
  | { type: "probe"; value: Model; detect: boolean };

export default function ModelProvidersPage() {
  const key = useStore(authStore, getAuthSessionKey);
  return (
    <WorkspaceShell>
      <WorkspaceModels key={key} />
    </WorkspaceShell>
  );
}

function WorkspaceModels() {
  const inv = useModelsQuery<Inventory>("/models");
  const catalog = useModelsQuery<Presets>("/model-providers");
  const failed = inv.isError || catalog.isError;
  if (failed || !inv.data || !catalog.data)
    return (
      <PageContainer title="模型供应商">
        {failed ? (
          <Button
            variant="secondary"
            startIcon={<RefreshCw />}
            onClick={() => {
              void inv.refetch();
              void catalog.refetch();
            }}
          >
            加载失败，重新加载
          </Button>
        ) : (
          <LoadingState label="正在加载模型供应商…" bones="model-list" />
        )}
      </PageContainer>
    );
  return <Management inventory={inv.data} presets={catalog.data} />;
}

function Management({ inventory, presets }: { inventory: Inventory; presets: Presets }) {
  const auth = useAuthRequest();
  const cache = useQueryClient();
  const scope = useStore(authStore, getAuthSessionKey);
  const admin = useStore(authStore, (state) => canManageModels(state.workspace));
  const [tab, setTab] = useState("manage");
  const [selected, select] = useState("");
  const [filter, setFilter] = useState("");
  const [search, setSearch] = useState("");
  const [panel, setPanel] = useState<Panel>();
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const active = useRef<AbortController | null>(null);
  useEffect(() => () => active.current?.abort(), []);
  const { connections, models, defaults } = inventory;
  const conn = connections.find((c) => c.id === selected) ?? connections[0];
  const all = models.filter((m) => m.connection_id === conn?.id);
  const visible = all.filter((m) => (m.name + " " + m.remote_id).toLowerCase().includes(search.toLowerCase()));
  const provider = (id: string) => presets.providers.find((p) => p.id === id)?.name ?? id;
  const protocol = (id: string) => presets.protocols.find((p) => p.id === id)?.name ?? id;
  function open(p?: Panel) {
    if (active.current) return;
    setPanel(p);
    setError("");
    setNotice("");
  }
  function choose(id: string) {
    select(id);
    setSearch("");
    setNotice("");
    setError("");
  }
  async function perform<T = unknown>(
    path: string,
    method: string,
    body?: Record<string, unknown>,
    done?: (response: T) => void,
    run?: (path: string, signal: AbortSignal, body?: Record<string, unknown>) => Promise<T>,
  ) {
    if (active.current) return;
    const ctl = new AbortController();
    active.current = ctl;
    setBusy(true);
    setNotice("");
    setError("");
    try {
      const out = await (run ? run(path, ctl.signal, body) : request<T>(auth, path, ctl.signal, method, body));
      if (ctl.signal.aborted || auth.canNotify?.() === false) return;
      setPanel(undefined);
      if (done) done(out);
      else setNotice("已保存");
    } catch (e) {
      if (!ctl.signal.aborted && auth.canNotify?.() !== false) {
        const msg =
          e instanceof ApiError
            ? ((e.data as { errors?: { message: string }[] } | null)?.errors?.[0]?.message ?? e.message)
            : e instanceof Error
              ? e.message
              : "操作失败，请重试";
        setError(msg);
      }
    } finally {
      if (!ctl.signal.aborted) {
        await cache.invalidateQueries({ queryKey: ["models", scope] });
        setBusy(false);
      }
      if (active.current === ctl) active.current = null;
    }
  }
  const close = () => open();
  const common = { busy, error, close, presets };
  const addConnection = () => open({ type: "connection" });
  const edit = (value: Model) => open({ type: "model", connection: conn, value });
  const remove = (value: Model | Connection) => open({ type: "remove", value });
  const toggleModel = (m: Model) => perform("/models/" + m.id, "PUT", { ...modelBody(m), enabled: !m.enabled });
  function switchModel(m: Model) {
    if (m.enabled && defaults.some((d) => d.model_id === m.id)) {
      open({ type: "disable", value: m });
      return;
    }
    void toggleModel(m);
  }
  function saveDefault(kind: Kind, id: string) {
    const previous_id = defaults.find((d) => d.kind === kind)?.model_id ?? "";
    void perform("/model-defaults", "PUT", { kind, model_id: id, previous_id }, () =>
      setPanel({ type: "defaults" }),
    );
  }
  const buttons =
    admin && tab === "manage" ? (
      <>
        <Button
          variant="bright"
          startIcon={<Settings2 />}
          disabled={busy || !models.length}
          onClick={() => open({ type: "defaults" })}
        >
          默认模型
        </Button>
        <Button startIcon={<Plus />} disabled={busy || !inventory.configured} onClick={addConnection}>
          添加连接
        </Button>
      </>
    ) : null;
  const groups = presets.providers
    .map((p) => ({
      ...p,
      items: connections.filter(
        (c) => c.provider === p.id && (p.name + " " + c.name).toLowerCase().includes(filter.toLowerCase()),
      ),
    }))
    .filter((p) => p.items.length);
  return (
    <PageContainer title="模型供应商" actions={buttons} headerClassName="mb-4 border-0 pb-1">
      <Tabs value={tab} onValueChange={(v) => setTab(String(v))} className="min-w-0">
        <TabsList variant="line" aria-label="模型供应商">
          <TabsTrigger value="manage">
            <Link2 />
            模型管理
          </TabsTrigger>
          <TabsTrigger value="usage">
            <ChartNoAxesColumn />
            用量统计
          </TabsTrigger>
        </TabsList>
        <TabsContent value="manage" className="min-w-0 border-t pt-5 text-sm">
          {admin && !inventory.configured && (
            <p role="alert" className="mb-4 rounded-lg bg-muted p-3">
              请在服务端配置 ORBIS_MODEL_KEY 后启用模型连接。
            </p>
          )}
          {!panel && error && (
            <p role="alert" className="mb-4 text-destructive">
              {error}
            </p>
          )}
          {!panel && notice && (
            <p role="status" className="mb-4 flex items-center gap-2 rounded-lg bg-info p-3 text-info-foreground">
              <Check size={16} />
              {notice}
            </p>
          )}
          {!conn ? (
            <div className="flex min-h-80 flex-col items-center justify-center gap-3 py-12">
              <span className="grid size-16 place-items-center rounded-2xl bg-info text-info-foreground">
                <Boxes size={32} />
              </span>
              <h2 className="text-lg font-semibold">{admin ? "连接第一个模型供应商" : "暂无可用模型"}</h2>
              <p className="max-w-sm text-center text-muted-foreground">
                {admin
                  ? "使用供应商或中转站的 API Key，接入工作空间模型。"
                  : "空间管理员启用模型后，它们会显示在这里。"}
              </p>
              {admin && inventory.configured && (
                <Button className="mt-2" variant="secondary" onClick={addConnection} startIcon={<Plus />}>
                  选择供应商
                </Button>
              )}
            </div>
          ) : (
            <div className="grid min-w-0 gap-5 xl:grid-cols-[228px_minmax(0,1fr)]">
              <div className="grid min-w-0 gap-2 xl:hidden">
                <Picker
                  disabled={busy}
                  label="选择连接"
                  search
                  value={conn.id}
                  onChange={choose}
                  items={connections.map((c) => ({ value: c.id, label: provider(c.provider) + " · " + c.name }))}
                />
              </div>
              <aside className="hidden min-w-0 space-y-5 border-r pr-5 xl:block" aria-label="模型连接">
                <Filter label="搜索连接" value={filter} onChange={setFilter} />
                {groups.map((p) => (
                  <div key={p.id}>
                    <h2 className="mb-1 px-2 text-xs font-medium text-muted-foreground">{p.name}</h2>
                    {p.items.map((c) => (
                      <Button
                        key={c.id}
                        variant="ghost"
                        disabled={busy}
                        aria-pressed={conn.id === c.id}
                        className="h-9 w-full justify-start gap-2 px-2 aria-pressed:bg-muted"
                        onClick={() => choose(c.id)}
                      >
                        <span className="min-w-0 truncate">{c.name}</span>
                        <span className="ml-auto text-xs tabular-nums text-muted-foreground">
                          {c.enabled ? models.filter((m) => m.connection_id === c.id).length : "已停用"}
                        </span>
                      </Button>
                    ))}
                  </div>
                ))}
                {!groups.length && <p className="px-2 text-muted-foreground">未找到连接</p>}
              </aside>
              <section className="min-w-0">
                <div className="flex flex-wrap items-center gap-3">
                  <ProviderIcon id={conn.provider} />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <h2 className="break-all text-base font-semibold">{conn.name}</h2>
                      <Badge variant={conn.enabled ? "info" : "secondary"}>
                        {conn.enabled ? "已启用" : "已停用"}
                      </Badge>
                    </div>
                    <p className="mt-1 break-all text-xs text-muted-foreground">
                      {provider(conn.provider)} · {protocol(conn.protocol)}
                    </p>
                  </div>
                  {admin && (
                    <div className="flex items-center gap-1 max-[520px]:w-full max-[520px]:justify-end">
                      <Button
                        variant="ghost"
                        size="sm"
                        disabled={!conn.enabled || busy}
                        onClick={() =>
                          void perform<TestResult>(
                            "/model-connections/" + conn.id + "/test",
                            "POST",
                            undefined,
                            (r) => setNotice("模型列表可访问 · " + r.duration_ms + " ms"),
                          )
                        }
                      >
                        测试连接
                      </Button>
                      <Button
                        size="icon-sm"
                        variant="ghost"
                        aria-label="编辑连接"
                        disabled={busy}
                        onClick={() => open({ type: "connection", value: conn })}
                      >
                        <Pencil />
                      </Button>
                      <Button
                        size="icon-sm"
                        variant="ghost"
                        aria-label="删除连接"
                        disabled={busy}
                        onClick={() => remove(conn)}
                      >
                        <Trash2 />
                      </Button>
                    </div>
                  )}
                </div>
                {conn.base_url && (
                  <p className="mt-3 break-all rounded-lg bg-muted px-3 py-2 font-mono text-xs text-muted-foreground">
                    {conn.base_url}
                  </p>
                )}
                <div className="mb-3 mt-7 flex flex-wrap items-center gap-2">
                  <h3 className="mr-auto font-semibold">
                    模型 <span className="ml-1 text-muted-foreground">{all.length}</span>
                  </h3>
                  {admin && (
                    <>
                      <Button
                        variant="bright"
                        disabled={!conn.enabled || busy}
                        startIcon={<RefreshCw />}
                        onClick={() =>
                          void perform<{ items: string[] }>(
                            "/model-connections/" + conn.id + "/discover",
                            "POST",
                            undefined,
                            (r) => setPanel({ type: "discover", connection: conn, ids: r.items }),
                          )
                        }
                      >
                        获取模型
                      </Button>
                      <Button
                        variant="secondary"
                        disabled={busy}
                        startIcon={<Plus />}
                        onClick={() => open({ type: "model", connection: conn })}
                      >
                        添加模型
                      </Button>
                    </>
                  )}
                </div>
                {all.length > 0 && <Filter label="搜索模型" value={search} onChange={setSearch} />}
                {busy && !panel && <LoadingState compact label="正在处理…" />}
                {!visible.length ? (
                  <p className="my-4 rounded-xl border border-dashed px-3 py-12 text-center text-muted-foreground">
                    {search
                      ? "未找到匹配模型"
                      : admin
                        ? "获取上游模型列表，或手动添加模型 ID。"
                        : "当前连接暂无可用模型"}
                  </p>
                ) : (
                  <ModelRows
                    visible={visible}
                    conn={conn}
                    defaults={defaults}
                    protocol={protocol}
                    busy={busy}
                    actions={
                      admin
                        ? {
                            probe: (value, detect) => open({ type: "probe", value, detect }),
                            edit,
                            remove,
                            switchModel,
                          }
                        : undefined
                    }
                  />
                )}
              </section>
            </div>
          )}
        </TabsContent>
        <TabsContent value="usage" className="min-w-0 border-t">
          <Usage presets={presets} />
        </TabsContent>
      </Tabs>
      {panel?.type === "connection" && (
        <ConnectionEditor
          {...common}
          current={panel.value}
          save={(body) =>
            void perform<{ id: string }>(
              panel.value ? "/model-connections/" + panel.value.id : "/model-connections",
              panel.value ? "PUT" : "POST",
              body,
              (r) => {
                choose(r.id);
                setNotice("连接已保存");
              },
            )
          }
        />
      )}
      {panel?.type === "model" && (
        <ModelEditor
          {...common}
          inventory={inventory}
          conn={panel.connection}
          current={panel.value}
          save={(body) =>
            void perform(panel.value ? "/models/" + panel.value.id : "/models", panel.value ? "PUT" : "POST", body)
          }
        />
      )}
      {panel?.type === "discover" && (
        <Discovery
          {...common}
          ids={panel.ids}
          inventory={inventory}
          conn={panel.connection}
          save={(body) => void perform("/models/batch", "POST", body)}
        />
      )}
      {panel?.type === "defaults" && <Defaults {...common} inventory={inventory} saveDefault={saveDefault} />}
      {panel?.type === "disable" && <Disable {...common} panel={panel} toggleModel={toggleModel} />}
      {panel?.type === "remove" && (
        <Remove
          {...common}
          panel={panel}
          inventory={inventory}
          remove={() => {
            const { value } = panel;
            void perform(
              ("remote_id" in value ? "/models/" : "/model-connections/") +
                value.id +
                "?expected_version=" +
                value.version,
              "DELETE",
              undefined,
              () => setNotice("已删除"),
            );
          }}
        />
      )}
      {panel?.type === "probe" && (
        <Probe
          {...common}
          panel={panel}
          cancel={() => {
            active.current?.abort();
            active.current = null;
            setBusy(false);
            close();
          }}
          run={(feature, operationID) => {
            const { value, detect } = panel;
            void perform<TestResult>(
              "/models/" + value.id + (detect ? "/detect" : "/test"),
              "POST",
              detect ? { feature, operation_id: operationID } : { operation_id: operationID },
              (r) =>
                setNotice(
                  value.name +
                    " · " +
                    (detect ? features[feature] + " 检测通过" : "模型可用") +
                    " · " +
                    r.duration_ms +
                    " ms" +
                    (r.dimensions ? " · " + r.dimensions + " 维" : ""),
                ),
              (path, signal, body) => checkModel(auth, path, signal, body!),
            );
          }}
        />
      )}
    </PageContainer>
  );
}
