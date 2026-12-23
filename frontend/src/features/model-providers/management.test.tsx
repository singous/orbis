import type { ReactNode } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, it, expect, vi } from "vitest";
import Page from "./ModelProvidersPage";
import { aggregate } from "./usage-metrics";
import type { Inventory, Presets, Summary } from "./api";

const store = vi.hoisted(() => ({
  state: { sessionGeneration: 1, user: { id: "user" }, workspace: { id: "a", role: "owner" } },
  request: vi.fn(),
}));
vi.mock("zustand", () => ({ useStore: (_: unknown, selector: (s: unknown) => unknown) => selector(store.state) }));
vi.mock("../workspace/WorkspaceShell", () => ({
  WorkspaceShell: ({ children }: { children: ReactNode }) => children,
}));
vi.mock("../../shared/auth/use-auth-request", () => ({
  useAuthRequest: () => ({ workspaceId: store.state.workspace.id }),
  authRequestOptions: () => ({}),
}));
vi.mock("../../shared/api/api-client", async (orig) => ({
  ...(await orig<typeof import("../../shared/api/api-client")>()),
  apiRequest: store.request,
}));

const inventory: Inventory = {
  configured: true,
  connections: [
    {
      id: "one",
      provider: "custom",
      protocol: "chat",
      name: "Gateway",
      base_url: "https://example.com/v1",
      enabled: true,
      version: 1,
    },
  ],
  models: [
    {
      id: "m1",
      remote_id: "alias",
      name: "Model A",
      kind: "llm",
      connection_id: "one",
      protocol: "",
      enabled: true,
      version: 2,
      baseline: {},
      overrides: { tools: false, context_window: 128000 },
    },
  ],
  detections: [],
  defaults: [],
};
const presets: Presets = {
  providers: [{ id: "custom", name: "自定义", base_url: "", protocol: "chat" }],
  protocols: [{ id: "chat", name: "OpenAI Chat Completions", kind: "llm" }],
  catalog: [],
};
const usage: Summary = {
  day: "2026-10-11",
  actor_id: "other",
  actor_name: "张三",
  kind: "llm",
  connection_id: "one",
  connection_name: "Gateway",
  model_id: "m1",
  model_name: "Model A",
  source: "test",
  provider: "custom",
  input_tokens: 20,
  output_tokens: 10,
  cached_tokens: 12,
  first_ms: null,
  first_count: 0,
  duration_ms: 30,
  calls: 1,
  success: 1,
  cancelled: 0,
  audio_ms: null,
  missing: 0,
};
function frame() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const tree = () => (
    <QueryClientProvider client={client}>
      <Page />
    </QueryClientProvider>
  );
  const view = render(tree());
  return () => view.rerender(tree());
}
beforeEach(() => {
  store.state.workspace = { id: "a", role: "owner" };
  store.request.mockReset().mockImplementation(async (path: string, opts: { method: string }) => {
    if (opts.method !== "GET") return {};
    if (path.endsWith("/model-providers")) return presets;
    if (path.includes("/model-usage")) return { items: [usage] };
    return path.includes("/a/") ? inventory : { ...inventory, models: [], connections: [] };
  });
});
describe("workspace models", () => {
  it("allows a reader to see usage including other members without management actions", async () => {
    store.state.workspace.role = "viewer";
    frame();
    expect(await screen.findByText("Model A")).toBeVisible();
    expect(screen.queryByRole("button", { name: "添加连接" })).toBeNull();
    expect(screen.queryByRole("button", { name: "编辑连接" })).toBeNull();
    await userEvent.click(screen.getByRole("tab", { name: "用量统计" }));
    expect(await screen.findByText("调用趋势")).toBeVisible();
    expect(screen.getByText("Model A · Gateway")).toBeVisible();
  });
  it("clears secrets and forms on workspace change", async () => {
    const rerender = frame();
    await userEvent.click(await screen.findByRole("button", { name: "编辑连接" }));
    const key = await screen.findByLabelText("API Key");
    expect(key).toHaveValue("");
    fireEvent.change(key, { target: { value: "synthetic" } });
    store.state.workspace = { id: "b", role: "owner" };
    rerender();
    expect(screen.queryByLabelText("API Key")).toBeNull();
    expect(await screen.findByText("连接第一个模型供应商")).toBeVisible();
    expect(screen.queryByText("Model A")).toBeNull();
  });
  it("resets one field while keeping explicit false and the real model ID", async () => {
    frame();
    await userEvent.click(await screen.findByRole("button", { name: "编辑Model A" }));
    await userEvent.click(await screen.findByRole("button", { name: "恢复默认上下文窗口" }));
    await userEvent.click(screen.getByRole("button", { name: "保存模型" }));
    await waitFor(() =>
      expect(store.request).toHaveBeenCalledWith(
        "/v1/workspaces/a/models/m1",
        expect.objectContaining({
          method: "PUT",
          body: expect.objectContaining({ overrides: { tools: false }, remote_id: "alias", expected_version: 2 }),
        }),
      ),
    );
  });
  it("requires an explicit confirmation for paid probes", async () => {
    frame();
    await userEvent.click(await screen.findByRole("button", { name: "测试" }));
    expect(await screen.findByText(/可能产生费用/)).toBeVisible();
    expect(store.request.mock.calls.some(([path]) => path.endsWith("/test"))).toBe(false);
    await userEvent.click(screen.getByRole("button", { name: "取消" }));
    expect(store.request.mock.calls.some(([path]) => path.endsWith("/test"))).toBe(false);
  });
  it("polls the same check after confirmation and reports the result", async () => {
    const original = store.request.getMockImplementation()!;
    store.request.mockImplementation(async (path: string, opts: { method: string }) => {
      if (path.endsWith("/test")) return { status: "running" };
      if (path.includes("/model-checks/")) return { status: "success", result: { duration_ms: 72 } };
      return original(path, opts);
    });
    frame();
    await userEvent.click(await screen.findByRole("button", { name: "测试" }));
    await userEvent.click(await screen.findByRole("button", { name: "确认调用" }));
    expect(await screen.findByText(/模型可用 · 72 ms/, {}, { timeout: 3000 })).toBeVisible();
    const calls = store.request.mock.calls.filter(([path]) => path.endsWith("/test"));
    expect(calls).toHaveLength(1);
    expect(store.request).toHaveBeenCalledWith(
      "/v1/workspaces/a/model-checks/" + calls[0][1].body.operation_id,
      expect.objectContaining({ method: "GET" }),
    );
  });
  it("does not double-count cache hits and preserves unknown versus zero", () => {
    expect(aggregate([usage])).toMatchObject({ tokens: 30, cached: 12, audio: null });
    expect(aggregate([{ ...usage, input_tokens: null, output_tokens: null }])).toMatchObject({ tokens: null });
    expect(aggregate([{ ...usage, input_tokens: 0, output_tokens: null }])).toMatchObject({ tokens: 0 });
  });
});
