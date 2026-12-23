import { useQueries, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { useStore } from "zustand";
import { Button } from "@orbis/ui/button";
import { Textarea } from "@orbis/ui/textarea";
import { cn } from "@orbis/ui/cn";
import { FileText, ListChecks, Paperclip, PencilLine, Save, X } from "@orbis/ui/icons";
import { authStore, getAuthSessionKey } from "../../shared/auth/auth-store";
import { useAuthRequest } from "../../shared/auth/use-auth-request";
import { getNote } from "../documents/api";
import { getBotReceipt, type Profile, type Task } from "./api";
import { DocumentPicker } from "./DocumentPicker";
import { pendingDraft, readDraft, storeDraft, type Draft } from "./draft";
import type { BotSave } from "./use-bot-data";

const suggestions = [
  { label: "整理周报", icon: ListChecks, prompt: "请按本周进展、待核实事项和下周计划整理一份周报。" },
  { label: "核对资料", icon: FileText, prompt: "请对照参考文档，列出结论不一致的地方，并标明各自的出处。" },
  { label: "改写文稿", icon: PencilLine, prompt: "请根据参考文档整理一版简明的说明，保留关键细节和数据。" },
];

type Props = {
  bot: Profile;
  task?: Task;
  source?: string;
  save: BotSave;
  busy: boolean;
  onSaved?: (taskId: string, review?: boolean) => void;
};

export function TaskComposer({ bot, task, source, save, busy, onSaved }: Props) {
  const auth = useAuthRequest();
  const client = useQueryClient();
  const session = useStore(authStore, getAuthSessionKey);
  const user = useStore(authStore, state => state.user?.id);
  const credential = useStore(authStore, state => state.credentialID);
  const key = `orbis.bot-draft.v1:${credential}:${user}:${auth.workspaceId}:${bot.id}:${task?.id ?? source ?? "new"}`;
  const [draft, setDraft] = useState(() => readDraft(key, task ? undefined : source));
  const [recovering, setRecovering] = useState(() => Boolean(draft.pending));
  const input = useRef<HTMLTextAreaElement>(null);
  const [picking, setPicking] = useState(false);
  const docs = useQueries({ queries: draft.documentIds.map(id => ({
    queryKey: ["bot-source", auth.workspaceId, id],
    queryFn: ({ signal }: { signal: AbortSignal }) => getNote(id, { ...auth, feedback: { error: false } }, signal),
    retry: false,
  })) });
  const operationId = draft.pending?.id;
  const check = useQuery({
    queryKey: ["bot-receipt", user, auth.workspaceId, operationId],
    queryFn: ({ signal }) => getBotReceipt(auth, operationId!, signal),
    enabled: Boolean(operationId) && recovering && !busy,
    retry: false, meta: { silent: true },
    refetchOnWindowFocus: false,
  });
  // A page can reload between the server commit and the client's success handler.
  // Reconcile a matching receipt only. Never auto-resend an uncertain write.
  useEffect(() => {
    const receipt = check.data;
    if (!operationId || !receipt?.task_id || receipt.bot_id !== bot.id || (task && task.id !== receipt.task_id)) return;
    const empty = { text: "", documentIds: [], pending: null };
    storeDraft(key, empty);
    setDraft(empty);
    void client.invalidateQueries({ queryKey: ["bots", session] });
    onSaved?.(receipt.task_id);
  }, [bot.id, check.data, key, onSaved, operationId, task, client, session]);

  const ready = draft.text.trim() && (draft.pending || docs.every(q => q.isSuccess)) && !busy && !check.isFetching;
  function update(change: Partial<Draft>) {
    const next = { ...draft, pending: null, ...change };
    storeDraft(key, next);
    setDraft(next);
  }
  function commit(review = false) {
    if (!ready) return;
    const current = pendingDraft(draft, task?.version ?? bot.version);
    setRecovering(false);
    update(current);
    const change = task
      ? { type: "message" as const, task: { ...task, version: current.pending.version }, text: draft.text }
      : { type: "draft" as const, bot: { ...bot, version: current.pending.version }, text: draft.text, ids: draft.documentIds };
    save(change, receipt => {
      update({ text: "", documentIds: [] });
      if (receipt.task_id) onSaved?.(receipt.task_id, review);
    }, {
      operationId: current.pending.id,
      onConflict: () => update({ pending: null }),
      onUncertain: () => setRecovering(true),
    });
  }
  const placeholder = task ? "补充要求或上下文…" : `想交给${bot.name}什么任务？`;
  return <>
    <form className="w-full rounded-3xl border border-input bg-card p-3 shadow-sm transition-shadow focus-within:border-ring/60 focus-within:shadow-md" onSubmit={event => { event.preventDefault(); commit(); }}>
      {draft.documentIds.length > 0 && <div className="mb-2 flex flex-wrap gap-1.5" aria-label="已选择文档">
        {draft.documentIds.map((id, i) => {
          const title = docs[i].isError ? "文档不可用" : docs[i].data?.title ?? "读取文档…";
          return <Button type="button" key={id} size="sm" variant="secondary" disabled={busy}
            className={cn("max-w-full", docs[i].isError && "text-destructive")} aria-label={`移除 ${title}`}
            onClick={() => update({ documentIds: draft.documentIds.filter(value => value !== id) })}>
            <FileText /><span className="truncate">{title}</span><X />
          </Button>;
        })}
      </div>}
      <Textarea ref={input} value={draft.text} aria-label={task ? "补充说明" : "任务内容"} placeholder={placeholder}
        maxLength={4000} disabled={busy} onChange={e => update({ text: e.currentTarget.value })}
        onKeyDown={e => {
          if (e.key === "Enter" && (e.ctrlKey || e.metaKey) && !e.nativeEvent.isComposing) {
            e.preventDefault();
            commit();
          }
        }}
        className="max-h-[min(28dvh,240px)] min-h-16 resize-none border-0 bg-transparent px-2 py-1 text-[15px] leading-6 shadow-none focus-visible:ring-0 md:text-[15px] dark:bg-transparent" />
      <div className="mt-2 flex flex-wrap items-center gap-1.5">
        {!task && <Button type="button" variant="ghost" size="sm" className="rounded-full text-muted-foreground" startIcon={<Paperclip />} disabled={busy || docs.some(q => q.isPending)} onClick={() => setPicking(true)}>添加文档</Button>}
        <span className="ms-auto text-xs text-muted-foreground">{draft.text.length > 3500 ? `${draft.text.length} / 4000` : ""}</span>
        <Button type="submit" className="rounded-full" variant={task || (draft.pending && !busy) ? "default" : "ghost"} disabled={!ready}
          startIcon={task || (draft.pending && !busy) ? <Save /> : undefined}>
          {check.isFetching ? "正在核实" : draft.pending && !busy ? "重试保存" : task ? "保存补充" : "保存任务"}
        </Button>
        {!task && (!draft.pending || busy) && <Button type="button" className="rounded-full px-3" disabled={!ready}
          onClick={() => commit(true)}>预览发送</Button>}
      </div>
    </form>
    {!task && !draft.text && <div className="mt-4 flex flex-wrap justify-center gap-2">
      {suggestions.map(({ label, prompt, icon: Icon }) =>
        <Button key={label} type="button" size="sm" variant="ghost" className="rounded-full text-muted-foreground" startIcon={<Icon />}
          disabled={busy} onClick={() => { update({ text: prompt }); input.current?.focus(); }}>{label}</Button>)}
    </div>}
    {picking && <DocumentPicker
      initial={docs.flatMap(q => q.isSuccess ? [{ id: q.data.id, title: q.data.title }] : [])}
      close={() => setPicking(false)} busy={busy}
      onApply={items => { update({ documentIds: items.map(s => s.id) }); setPicking(false); input.current?.focus(); }} />}
  </>;
}

export function ComposerFrame({ children }: { children: ReactNode }) {
  return <div className="mx-auto w-full max-w-3xl px-5 pb-5 max-sm:px-3 max-sm:pb-3">
    {children}
    <p className="mt-3 text-center text-xs text-muted-foreground">确认生成后才会调用模型。</p>
  </div>;
}
