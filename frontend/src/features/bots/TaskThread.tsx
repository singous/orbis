import { useEffect, useRef, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { Button } from "@orbis/ui/button";
import { Badge } from "@orbis/ui/badge";
import { Textarea } from "@orbis/ui/textarea";
import { FileText, FileWarning, Pencil, RotateCcw, Settings2 } from "@orbis/ui/icons";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@orbis/ui/dialog";
import { BriefPreview } from "./BriefPreview";
import { PrivateReply } from "./PrivateReply";
import { BotAvatar } from "./BotAvatar";
import { DocumentPicker } from "./DocumentPicker";
import { TaskComposer, ComposerFrame } from "./TaskComposer";
import { activeRun, type Brief, type Profile, type Run } from "./api";
import type { BotSave } from "./use-bot-data";

const time = new Intl.DateTimeFormat("zh-CN", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Shanghai" });

function References({ brief }: { brief: Brief }) {
  return <div className="flex flex-wrap gap-1.5">
    {brief.sources.map((s, index) => <Link className="focus-ring flex max-w-full items-center gap-1 rounded-lg bg-accent px-2 py-1 text-sm text-foreground hover:text-info-foreground"
      to={`/documents/${s.id}`} key={s.id}>
      <FileText className="size-4 shrink-0" />
      <span className="shrink-0 text-xs text-muted-foreground">[{index + 1}]</span>
      <span className="truncate">{s.title}</span>
      <span className="shrink-0 text-xs text-muted-foreground">v{s.version}</span>
      {s.changed && <span className="shrink-0 text-xs text-info-foreground">已更新</span>}
    </Link>)}
    {brief.unavailable_sources > 0 && <span className="flex items-center gap-1 text-sm text-muted-foreground">
      <FileWarning className="size-4" />{brief.unavailable_sources} 篇文档不可用
    </span>}
  </div>;
}

const failureText: Record<string, string> = {
  model_changed: "模型配置已变化，请重新确认。",
  source_changed: "参考资料已变化，请先核对文档。",
  context_unavailable: "当前无法读取任务资料。",
  model_unavailable: "当前工作空间的模型暂不可用。",
  interrupted: "执行中断，没有自动重试。",
  invalid_result: "未收到可用的回复。",
  incomplete_reply: "模型未能完整回复。请缩小任务范围后再试。",
  generation_failed: "生成失败，请检查模型服务后再试。",
};

function RunRecord({ run, brief, bot }: { run: Run; brief: Brief; bot: Profile }) {
  const stale = run.task_version !== brief.task.version;
  const label = { queued: "排队中", running: "正在生成", succeeded: "已回复", failed: "未完成", cancelled: "已停止" }[run.status];
  return <article className="min-w-0">
    <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
      <BotAvatar avatar={bot.avatar} className="size-7" />
      <span className="min-w-0 max-w-52 truncate text-sm font-semibold text-foreground">{bot.name}</span>
      <span className="max-w-full truncate" title={run.model_name}>{run.model_name}</span>
      <time dateTime={new Date(run.queued_at_ms).toISOString()}>{time.format(run.queued_at_ms)}</time>
      <span role="status" className={run.status === "succeeded" ? "sr-only" : undefined}>{label}</span>
      {stale && <span>历史版本</span>}
    </div>
    {run.hidden ? <p className="mt-2 text-sm text-muted-foreground">关联资料已发生变化，原回复已隐藏。</p> :
      run.status === "succeeded" ? <PrivateReply run={run} brief={brief} /> :
      run.status === "failed" && <p className="mt-2 text-sm text-destructive">{failureText[run.failure] ?? "未能生成回复。"}</p>}
  </article>;
}

type Props = { bot: Profile; brief: Brief; busy: boolean; save: BotSave };

export function TaskThread({ bot, brief, busy, save }: Props) {
  const { state, pathname, search } = useLocation();
  const navigate = useNavigate();
  const reviewOnOpen = state?.reviewTask === brief.task.id;
  const [preview, setPreview] = useState(reviewOnOpen);
  useEffect(() => {
    // Consume this navigation intent once. Back and reload only open the saved task.
    if (reviewOnOpen) void navigate({ pathname, search }, { replace: true, state: null });
  }, [reviewOnOpen, pathname, search, navigate]);
  const [sourceEdit, setSourceEdit] = useState<Brief | null>(null);
  const [edit, setEdit] = useState<{ task: Brief["task"]; position: number; text: string } | null>(null);
  const { task } = brief;
  const active = activeRun(brief.runs[0]?.status);
  const editable = !bot.is_archived && task.status === "draft" && !active;
  const last = brief.messages.length;
  const recentRun = brief.runs[0]?.id;
  const lastNote = useRef<HTMLLIElement>(null);
  const history = useRef<HTMLElement>(null);
  const previous = useRef({ last, recentRun });
  const firstMessage = brief.messages[0];
  const first = brief.messages[0]?.body ?? "";
  const details = first.startsWith(task.title) ? first.slice(task.title.length).trim() : first;

  useEffect(() => {
    // Older replies sit below the notes. Move to the new item, not the
    // end of an older, possibly very long, answer.
    if (last > previous.current.last) lastNote.current?.scrollIntoView({ block: "nearest" });
    if (recentRun && recentRun !== previous.current.recentRun) {
      history.current?.firstElementChild?.scrollIntoView({ block: "nearest" });
    }
    previous.current = { last, recentRun };
  }, [last, recentRun]);

  return <section className="flex min-h-0 min-w-0 flex-1 flex-col" aria-label="任务详情">
    <div className="min-h-0 grow overflow-y-auto overscroll-contain px-5 max-sm:px-3">
      <div className="mx-auto grid w-full min-w-0 max-w-3xl grid-cols-[minmax(0,1fr)] gap-5 py-8 sm:px-5">
        <div>
          <div className="flex flex-wrap items-center gap-3">
            <Badge variant={editable ? "info" : "secondary"}>{task.status === "cancelled" ? "已取消" : active ? "处理中" : brief.runs[0]?.status === "succeeded" && brief.runs[0].task_version === task.version ? "已回复" : "任务草稿"}</Badge>
            <time className="text-xs text-muted-foreground" dateTime={new Date(task.created_at_ms).toISOString()}>{time.format(task.created_at_ms)}</time>
          </div>
          <h1 className="mt-3 text-xl leading-8 font-semibold wrap-anywhere sm:text-2xl">{task.title}</h1>
          {details && <p className="mt-3 whitespace-pre-wrap text-[15px] leading-6 wrap-anywhere">{details}</p>}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {editable && <Button startIcon={<FileText />} size="sm" variant="outline" onClick={() => setPreview(true)}>查看简报</Button>}
          {editable && <Button size="sm" variant="ghost" startIcon={<Pencil />} disabled={busy}
            onClick={() => setEdit({ task, position: firstMessage.position, text: firstMessage.body })}>修改任务</Button>}
          {editable && <Button size="sm" variant="ghost" startIcon={<Settings2 />} onClick={() => setSourceEdit(brief)} disabled={busy}>管理文档</Button>}
          {(active || editable) && <Button size="sm" variant="ghost" className="ms-auto text-muted-foreground" disabled={busy}
            onClick={() => save({ type: "state", task, action: "cancel" })}>取消任务</Button>}
        </div>
        {(brief.sources.length > 0 || brief.unavailable_sources > 0) && <References brief={brief} />}
        <ol className="grid min-w-0 grid-cols-[minmax(0,1fr)] gap-6 empty:hidden" aria-label="任务说明">
          {brief.messages.slice(1).map(m => <li key={m.position} ref={m.position === last ? lastNote : undefined} className="grid min-w-0 grid-cols-[minmax(0,1fr)] gap-2">
            <div className="flex items-center gap-3 text-xs text-muted-foreground">
              <span>补充说明</span>
              <time dateTime={new Date(m.created_at_ms).toISOString()}>{time.format(m.created_at_ms)}</time>
              {editable && <Button type="button" variant="ghost" size="icon-xs" aria-label={`修改第 ${m.position - 1} 条补充说明`}
                onClick={() => setEdit({ task, position: m.position, text: m.body })} disabled={busy}><Pencil /></Button>}
            </div>
            <div className="w-fit max-w-full rounded-2xl rounded-tl-md bg-accent px-4 py-3 text-[15px] leading-7 whitespace-pre-wrap wrap-anywhere">{m.body}</div>
          </li>)}
        </ol>
        {brief.runs.length > 0 && <section ref={history} className="grid min-w-0 grid-cols-[minmax(0,1fr)] gap-5 border-t border-border pt-5" aria-label="执行记录">
          {brief.runs.map(item => <RunRecord key={item.id} run={item} brief={brief} bot={bot} />)}
        </section>}
        {brief.instructions && <details className="text-sm text-muted-foreground">
          <summary className="cursor-pointer font-medium">本次任务的长期要求</summary>
          <p className="mt-2 whitespace-pre-wrap wrap-anywhere">{brief.instructions}</p>
        </details>}
      </div>
    </div>
    {editable ? <ComposerFrame>
      <TaskComposer bot={bot} task={task} busy={busy} save={save} />
    </ComposerFrame> : <div className="flex justify-center gap-3 p-5">
      {!bot.is_archived && task.status === "cancelled" && <Button variant="secondary" startIcon={<RotateCcw />} disabled={busy}
        onClick={() => save({ type: "state", task, action: "reopen" })}>重新打开任务</Button>}
    </div>}
    {sourceEdit && editable && <DocumentPicker initial={sourceEdit.sources} busy={busy} close={() => setSourceEdit(null)}
      onApply={sources => save({ type: "sources", task: sourceEdit.task, ids: sources.map(s => s.id) }, () => setSourceEdit(null))} />}
    {editable && <BriefPreview busy={busy} save={save} open={preview} bot={bot} task={task} close={() => setPreview(false)} />}
    {edit && editable && <Dialog open onOpenChange={open => { if (!open && !busy) setEdit(null); }}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto p-5 sm:max-w-lg">
        <DialogHeader><DialogTitle>{edit.position === 1 ? "修改任务" : "修改补充说明"}</DialogTitle></DialogHeader>
        <Textarea autoFocus aria-label="修改内容" value={edit.text} disabled={busy} className="max-h-[50dvh] min-h-32 leading-6" maxLength={4000}
          onChange={event => setEdit({ ...edit, text: event.target.value })} />
        {edit.task.version !== task.version && <p role="alert" className="text-sm text-destructive">任务已在别处更新。请保留修改后重新打开。</p>}
        <div className="flex justify-end gap-2">
          <Button variant="ghost" disabled={busy} onClick={() => setEdit(null)}>取消</Button>
          <Button disabled={busy || !edit.text.trim() || edit.task.version !== task.version}
            onClick={() => save({ type: "edit-message", ...edit }, () => setEdit(null))}>保存修改</Button>
        </div>
      </DialogContent>
    </Dialog>}
  </section>;
}

export function NewTask({ bot, busy, save, source, onSaved }: Omit<Props, "brief"> & { source?: string; onSaved: (id: string, review?: boolean) => void }) {
  return <section className="flex min-h-0 flex-1 flex-col overflow-y-auto" aria-label="新任务">
    <div className="my-auto w-full py-8 sm:pb-[12vh]">
      <div className="mx-auto mb-8 flex max-w-xl flex-col items-center gap-3 px-5 text-center">
        <BotAvatar avatar={bot.avatar} className="size-20" />
        <h1 className="max-w-full text-2xl font-semibold tracking-tight wrap-anywhere">{bot.name}</h1>
        {bot.role && <p className="max-w-full text-sm text-muted-foreground wrap-anywhere">{bot.role}</p>}
      </div>
      {bot.is_archived ? <p className="text-center text-sm text-muted-foreground">已归档，可查看历史任务。</p> :
        <ComposerFrame><TaskComposer bot={bot} source={source} busy={busy} save={save} onSaved={onSaved} /></ComposerFrame>}
    </div>
  </section>;
}
