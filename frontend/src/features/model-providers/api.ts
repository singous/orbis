import { useQuery } from "@tanstack/react-query";
import { useStore } from "zustand";
import { apiRequest, workspacePath } from "../../shared/api/api-client";
import { authStore, getAuthSessionKey } from "../../shared/auth/auth-store";
import { useAuthRequest, authRequestOptions, type AuthRequestOptions } from "../../shared/auth/use-auth-request";

export const kinds = { llm: "语言模型", embedding: "向量模型", rerank: "重排序模型", asr: "语音识别" };
export type Kind = keyof typeof kinds;
export const features = {
  vision: "图片理解",
  thinking: "深度思考",
  tools: "工具调用",
  structured_output: "结构化输出",
  stream: "流式输出",
};
export type Feature = keyof typeof features;
export const sizes = { context_window: "上下文窗口", max_output: "最大输出 Token", dimensions: "向量维度" };
export type Capabilities = Partial<Record<Feature, boolean> & Record<keyof typeof sizes, number>>;
export type Connection = {
  id: string;
  name: string;
  provider: string;
  base_url?: string;
  protocol: string;
  enabled: boolean;
  version: number;
};
export type Model = {
  id: string;
  connection_id: string;
  name: string;
  remote_id: string;
  kind: Kind;
  protocol: string;
  enabled: boolean;
  version: number;
  baseline: Capabilities;
  overrides: Capabilities;
};
export type Inventory = {
  configured: boolean;
  connections: Connection[];
  models: Model[];
  defaults: { kind: Kind; model_id: string }[];
  detections: { model_id: string; feature: Feature; supported: boolean; checked_ms: number }[];
};
export type Presets = {
  providers: { id: string; name: string; base_url: string; protocol: string }[];
  protocols: { id: string; name: string; kind: Kind }[];
  catalog: { provider: string; remote_id: string; protocol: string; capabilities: Capabilities }[];
};
export type Summary = {
  day: string;
  actor_id: string;
  actor_name: string;
  connection_id: string;
  connection_name: string;
  provider: string;
  model_id: string;
  model_name: string;
  kind: Kind;
  source: string;
  calls: number;
  success: number;
  cancelled: number;
  duration_ms: number;
  first_ms: number | null;
  first_count: number;
  input_tokens: number | null;
  output_tokens: number | null;
  cached_tokens: number | null;
  audio_ms: number | null;
  missing: number;
};
export type TestResult = { duration_ms: number; dimensions?: number; supported?: boolean };

export function request<T>(
  auth: AuthRequestOptions,
  path: string,
  signal: AbortSignal,
  method = "GET",
  body?: Record<string, unknown>,
) {
  return apiRequest<T>(workspacePath(auth, path), {
    ...authRequestOptions(auth),
    method,
    body,
    signal,
    feedback: { error: false },
  });
}
export function useModelsQuery<T>(path: string) {
  const auth = useAuthRequest();
  const scope = useStore(authStore, getAuthSessionKey);
  return useQuery({
    queryKey: ["models", scope, path],
    queryFn: ({ signal }) => request<T>(auth, path, signal),
    retry: false,
    refetchOnWindowFocus: true,
  });
}
export function modelBody(m: Model) {
  const { connection_id, remote_id, name, kind, protocol, enabled, overrides, version } = m;
  return { connection_id, remote_id, name, kind, protocol, enabled, overrides, expected_version: version };
}

type Check = {
  id: string;
  status: "running" | "success" | "failed" | "cancelled";
  message: string;
  result?: TestResult;
};
function delay(signal: AbortSignal) {
  return new Promise<void>((resolve, reject) => {
    const cancel = () => {
      clearTimeout(timer);
      reject(signal.reason);
    };
    const timer = setTimeout(() => {
      signal.removeEventListener("abort", cancel);
      resolve();
    }, 800);
    signal.addEventListener("abort", cancel, { once: true });
  });
}

// The operation ID is generated once for the entire submission, including auth refresh.
export async function checkModel(
  auth: AuthRequestOptions,
  path: string,
  signal: AbortSignal,
  body: Record<string, unknown>,
) {
  const id = body.operation_id;
  const statusPath = "/model-checks/" + id;
  const stop = () => {
    void request(auth, statusPath, new AbortController().signal, "DELETE").catch(() => {
      /* A local cancel is best effort if the session has expired. */
    });
  };
  signal.addEventListener("abort", stop, { once: true });
  try {
    let job = await request<Check>(auth, path, signal, "POST", body);
    while (job.status === "running") {
      signal.throwIfAborted();
      await delay(signal);
      job = await request<Check>(auth, statusPath, signal);
    }
    if (job.status !== "success" || !job.result) throw new Error(job.message || "模型测试未完成");
    return job.result;
  } finally {
    signal.removeEventListener("abort", stop);
  }
}
