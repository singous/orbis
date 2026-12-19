import { useEffect } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { Button } from "@orbis/ui/button";
import { Copy, FileText } from "@orbis/ui/icons";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@orbis/ui/dialog";
import { useStore } from "zustand";
import { authStore, getAuthSessionKey } from "../../shared/auth/auth-store";
import { useAuthRequest } from "../../shared/auth/use-auth-request";
import { reportError } from "../../shared/api/request-feedback";
import { showToast } from "../../shared/ui/Toast";
import { LoadingState } from "../../shared/ui/LoadingState";
import { getTaskContext, type Brief, type Profile, type Task, type TaskContext } from "./api";
import type { BotSave } from "./use-bot-data";
import { canManageModels } from "../workspace/capabilities";
import { BotAvatar } from "./BotAvatar";

export function briefText(name: string, context: TaskContext) {
  return [
    [name, context.role].filter(Boolean).join(" · "),
    context.instructions && "长期要求\n" + context.instructions,
    ...context.messages.map((message, index) => (index ? "补充说明" : "任务") + "\n" + message.body),
    context.materials.length > 0 && "参考文档\n" + context.materials.map(({ source }) =>
      `- ${source.title}（v${source.version}）${source.changed ? " · 已更新" : ""}`).join("\n"),
    context.unavailable_sources > 0 && `${context.unavailable_sources} 篇文档不可用`,
  ].filter(Boolean).join("\n\n");
}

export function BriefPreview({ bot, task, open, close, save, busy }: { bot: Profile; task: Task; open: boolean; save: BotSave; busy: boolean; close: () => void }) {
  const auth = useAuthRequest();
  const client = useQueryClient();
  const session = useStore(authStore, getAuthSessionKey);
  const manageModels = useStore(authStore, state => canManageModels(state.workspace));
  const query = useQuery({
    queryKey: ["bot-context", session, open ? task.id : null, task.version],
    enabled: open,
    staleTime: 0,
    queryFn: ({ signal }) => getTaskContext(auth, task, signal),
    retry: false,
    gcTime: 0,
    refetchOnMount: "always",
  });
  const data = query.isSuccess && !query.isFetching ? query.data : undefined;
  const sourceChange = Boolean(data?.unavailable_sources || data?.materials.some(m => m.source.changed));
  // Invalidate derived text as soon as an updated or revoked source is detected.
  // Neither excerpts nor a previously visible answer should outlive its grant.
  useEffect(() => {
    if (!data) return;
    client.setQueryData<Brief>(["bots", session, "brief", bot.id, task.id], old =>
      old?.task.version === data.task.version
        ? {
            ...old, sources: data.materials.map(m => m.source), unavailable_sources: data.unavailable_sources,
            runs: sourceChange ? old.runs.map(run => run.status === "succeeded" ? { ...run, reply: "", hidden: true } : run) : old.runs,
          }
        : old);
  }, [client, data, session, bot.id, task.id, sourceChange]);
  if (!open) return null;

  const target = data?.target;
  async function copy() {
    if (!data) return;
    try {
      await navigator.clipboard.writeText(briefText(bot.name, data));
      showToast({ title: "已复制任务简报", tone: "success" });
    } catch (error) { reportError(error); }
  }
  return <Dialog open onOpenChange={open => { if (!open) close(); }}>
    <DialogContent className="max-h-[88dvh] grid-rows-[auto_minmax(0,1fr)_auto] p-5 sm:max-w-xl">
      <DialogHeader><DialogTitle>任务简报</DialogTitle></DialogHeader>
      <div className="grid min-h-0 gap-5 overflow-y-auto overscroll-contain pe-2 text-sm leading-6 wrap-anywhere">
        {query.isError ? <p role="alert">暂时无法核对任务，请关闭后重新打开。</p> :
          !data ? <LoadingState compact label="正在核对参考文档…" /> : <>
            <div className="flex items-center gap-2">
              <BotAvatar avatar={bot.avatar} className="size-8" />
              <span className="font-medium">{bot.name}</span>
              <span className="text-muted-foreground">{data.role}</span>
            </div>
            {data.instructions && <section><h3 className="mb-1 font-semibold">长期要求</h3>
              <p className="whitespace-pre-wrap">{data.instructions}</p></section>}
            <section><h3 className="mb-1 font-semibold">任务说明</h3>
              {data.messages.map(m => <p className="mt-1 whitespace-pre-wrap" key={m.position}>{m.body}</p>)}</section>
            {data.materials.length > 0 && <section className="grid gap-2">
              <h3 className="font-semibold">参考文档</h3>
              {data.materials.map(({ source, excerpts }, index) => <article className="grid min-w-0 gap-1 rounded-xl bg-accent px-4 py-3" key={source.id}>
                <Link className="focus-ring flex items-center gap-2 font-medium hover:text-info-foreground" to={`/documents/${source.id}`}>
                  <FileText className="size-4 shrink-0" />
                  <span className="shrink-0 text-xs text-muted-foreground">[{index + 1}]</span>
                  <span className="min-w-0 truncate">{source.title}</span>
                  <span className="shrink-0 text-xs text-muted-foreground">v{source.version}</span>
                  {source.changed && <span className="shrink-0 text-xs text-info-foreground">已更新</span>}
                </Link>
                {excerpts.length ? <details className="text-muted-foreground">
                  <summary className="cursor-pointer text-xs leading-6">查看已提交的原文节选</summary>
                  {excerpts.map(block => <p className="mt-1 whitespace-pre-wrap" key={block.block_id}>{block.text}{block.truncated && "…"}</p>)}
                </details> : <p className="text-xs text-muted-foreground">没有可预览的顶层文字</p>}
              </article>)}
            </section>}
            {data.unavailable_sources > 0 && <p role="status" className="text-muted-foreground">{data.unavailable_sources} 篇参考文档已不可用</p>}
          </>}
      </div>
      <div className="grid gap-3">
        {data && !target && <p className="text-xs leading-5 text-muted-foreground">
          当前空间没有可用的默认语言模型。{manageModels ?
            <Link className="focus-ring text-info-foreground hover:underline" to="/plugins/model-providers">设置默认模型</Link>
            : "请联系空间管理员设置。"}
        </p>}
        {target && <p className="text-xs text-muted-foreground wrap-anywhere">
          {sourceChange ? "请先核对已变化的来源并重新保存文档选择。" :
            `将把任务、职责、要求和所列文档节选发送至「${target.name}」，可能产生费用。`}
        </p>}
        <div className="flex flex-wrap items-center justify-end gap-2">
          <span className="me-auto text-xs text-muted-foreground">复制时不包含原文节选</span>
          <Button variant={target ? "secondary" : "default"} disabled={!data} startIcon={<Copy />} onClick={() => void copy()}>复制简报</Button>
          {target && <Button disabled={busy || sourceChange} onClick={() => save({ type: "generate", task, target }, close, { onConflict: close, onUncertain: close })}>生成一次回复</Button>}
        </div>
      </div>
    </DialogContent>
  </Dialog>;
}
