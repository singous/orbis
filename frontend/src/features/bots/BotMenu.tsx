import { Link } from "react-router-dom";
import { cn } from "@orbis/ui/cn";
import { Button } from "@orbis/ui/button";
import { Archive, ArrowLeft, Clock3, FileText, LoaderCircle, MessageSquare, Star, TriangleAlert, X } from "@orbis/ui/icons";
import { Skeleton } from "@orbis/ui/skeleton";
import { BotAvatar } from "./BotAvatar";
import type { Brief, Task } from "./api";
import type { useBotData } from "./use-bot-data";
import { botPath } from "./paths";

type Props = {
  data: ReturnType<typeof useBotData>;
  archived: boolean;
  taskId: string | null;
  source?: string;
};

const row = "focus-ring flex min-h-10 w-full min-w-0 items-center gap-2.5 rounded-xl px-2.5 py-1.5 text-sm hover:bg-card/60 aria-[current=page]:bg-card aria-[current=page]:font-medium";
const label = "mx-2.5 mb-2 text-xs font-medium text-muted-foreground";

const states = {
  queued: { label: "排队中", Icon: Clock3 },
  running: { label: "正在生成", Icon: LoaderCircle },
  succeeded: { label: "已回复", Icon: MessageSquare },
  failed: { label: "未完成", Icon: TriangleAlert },
  cancelled: { label: "已停止", Icon: X },
};

function TaskLink({ task, selected, archived, detail }: { task: Task; selected: boolean; archived: boolean; detail?: Brief }) {
  const latest = detail?.runs[0];
  const status = task.status === "cancelled" ? "cancelled" : detail && detail.task.version >= task.version
    ? (latest?.task_version === detail.task.version ? latest.status : undefined) : task.run_status;
  const { Icon, label } = status ? states[status] : { Icon: FileText, label: "" };
  return <Link to={botPath(task.bot_id, task.id, archived)} title={label ? task.title + " · " + label : task.title}
    aria-current={selected ? "page" : undefined}
    className={cn(row, "min-h-9 gap-2 py-1 text-[13px]", status === "cancelled" && "text-muted-foreground")}>
    <Icon aria-hidden="true" className={cn("size-3.5 shrink-0", status === "running" && "text-info-foreground motion-safe:animate-spin",
      status === "failed" && "text-destructive", status === "succeeded" && "text-info-foreground")} />
    <span className="truncate">{task.title}</span>
    {label && <span className="sr-only">{label}</span>}
  </Link>;
}

export function BotMenu({ data: { roster, profiles, selected, tasks, brief }, archived, taskId, source }: Props) {
  const entries = tasks.data?.pages.flatMap(page => page.items) ?? [];
  return <nav className="flex min-h-0 flex-1 flex-col px-3 pb-3" aria-label="Bot 导航">
    <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
      <section aria-label="Bot 名册" className="grid min-w-0 gap-1">
        {roster.isLoading && <Skeleton className="h-12" />}
        {profiles.map(bot => <Link key={bot.id} className={row} to={botPath(bot.id, null, archived, source)}
          aria-current={selected?.id === bot.id ? "page" : undefined}>
          <BotAvatar avatar={bot.avatar} className="size-8" />
          <span className="min-w-0 flex-1">
            <span className="block truncate">{bot.name}</span>
            {bot.role && <span className="block truncate text-xs font-normal text-muted-foreground">{bot.role}</span>}
          </span>
          {bot.is_primary && <Star className="size-3.5 shrink-0 fill-current text-info-foreground" aria-label="主 Bot" />}
        </Link>)}
        {roster.hasNextPage && <Button variant="ghost" size="sm" disabled={roster.isFetchingNextPage} onClick={() => void roster.fetchNextPage()}>更多 Bot</Button>}
      </section>
      {selected && <section aria-label="任务历史" className="mt-7 grid min-w-0">
        <h3 className={label}>任务记录</h3>
        {tasks.isLoading ? <Skeleton className="h-9" /> : tasks.isError ?
          <Button variant="ghost" size="sm" onClick={() => void tasks.refetch()}>重新加载</Button> :
          !entries.length && <p className="mx-2.5 text-xs text-muted-foreground">暂无任务</p>}
        {entries.map(task => <TaskLink key={task.id} task={task} archived={archived} selected={task.id === taskId}
          detail={task.id === taskId ? brief.data : undefined} />)}
        {tasks.hasNextPage && <Button variant="ghost" size="sm" disabled={tasks.isFetchingNextPage} onClick={() => void tasks.fetchNextPage()}>加载更多任务</Button>}
      </section>}
    </div>
    <Link to={botPath(undefined, null, !archived)} className={cn(row, "mt-3 text-muted-foreground hover:text-foreground")}>
      {archived ? <ArrowLeft className="size-4" /> : <Archive className="size-4" />}
      {archived ? "返回我的 Bot" : "已归档"}
    </Link>
  </nav>;
}
