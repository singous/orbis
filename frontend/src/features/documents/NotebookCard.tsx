import { cn } from "@orbis/ui/cn";
import { Button } from "@orbis/ui/button";
import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import type { Note, Notebook } from "@/shared/api/schemas";
import { formatNotebookEditDay } from "./notebook-update-time";
import { NotebookIcon } from "./NotebookIcon";
import { DocumentKindIcon } from "./DocumentKindIcon";
import { DocumentLink } from "./DocumentLink";
import { notebookCover } from "./notebook-cover";

type NotebookCardProps = {
  notebook: Notebook;
  noteCount?: number;
  compact?: boolean;
  actions?: ReactNode;
  recent?: readonly Pick<Note, "id" | "title" | "sheet_id" | "board_id" | "updated_at_ms">[];
  onRetry?: () => void;
  indexLoading: boolean;
};

export function NotebookCard({ notebook, noteCount, actions, recent, indexLoading, onRetry, compact }: NotebookCardProps) {
  const href = `/collections/${notebook.id}`;
  const now = Date.now();

  const cover = notebookCover(notebook.id);
  return (
    <article className={cn(
      "notebook-overview-card group/notebook min-w-0 rounded-xl bg-(--ob-notebook-card) shadow-(--ob-notebook-shadow)",
      "transition-[background-color,box-shadow] duration-150 motion-reduce:transition-none",
      "hover:bg-(--ob-notebook-card-active) hover:shadow-(--ob-notebook-shadow-active)",
      "focus-within:bg-(--ob-notebook-card-active) focus-within:shadow-(--ob-notebook-shadow-active)",
      "has-[[aria-expanded=true]]:bg-(--ob-notebook-card-active) has-[[aria-expanded=true]]:shadow-(--ob-notebook-shadow-active)",
    )}>
      <Link to={href} title={notebook.title} className={cn(
        "notebook-overview-card-link focus-ring relative isolate flex overflow-hidden rounded-t-xl border-(--ob-book-spine) text-(--ob-book-cover-ink) focus-visible:-outline-offset-2",
        compact ? "min-h-12 items-center gap-2.5 border-s-4 px-3 py-2" : "h-[139px] flex-col items-start justify-between border-s-[10px] py-[17px] ps-4 pe-3",
        cover.surface,
      )}>
        <img src={cover.artwork} alt="" className="pointer-events-none absolute inset-y-0 end-0 -z-10 h-full w-[min(48%,112px)] object-cover object-left opacity-60" />
        <NotebookIcon icon={notebook.icon} size="sm" className="size-5 rounded-none bg-transparent text-inherit [&>svg]:size-5" />
        <h3 className={cn("max-w-full font-semibold", compact ? "truncate text-sm" : "line-clamp-2 [font-family:var(--ob-book-cover-font)] text-2xl wrap-anywhere", "leading-tight")}>{notebook.title}</h3>
      </Link>
      <div className={compact ? "space-y-1 px-3 py-2" : "space-y-2 px-4 pt-2 pb-3.5"}>
        <div className="flex min-h-6 items-center justify-between gap-1 text-[11px] text-muted-foreground">
          <span className="truncate">最近更新{noteCount === undefined ? null : <span className="sr-only"> · {noteCount} 项</span>}</span>
          {actions ? <div className="flex shrink-0 items-center gap-0.5">{actions}</div> : null}
        </div>
        {recent?.length ? <ul className={cn("m-0 grid list-none p-0", compact ? "gap-0.5" : "gap-2")}>{recent.map(note =>
          <li key={note.id} className="min-w-0"><DocumentLink noteId={note.id} to={`/documents/${note.id}`} title={note.title} className="flex min-h-[23px] min-w-0 items-center gap-[7px] rounded-sm text-xs hover:bg-accent [&_svg]:text-muted-foreground">
            <DocumentKindIcon note={note} size={13} /><span className="min-w-0 flex-1 truncate">{note.title}</span>
            <time className="shrink-0 text-[10px] text-muted-foreground" dateTime={new Date(note.updated_at_ms).toISOString()}>{formatNotebookEditDay(note.updated_at_ms, now)}</time>
          </DocumentLink></li>,
        )}</ul> : <p className="px-0.5 py-2 text-xs text-muted-foreground">{onRetry ? <>无法读取最近更新。<Button variant="link" size="xs" className="h-auto p-0 text-inherit underline" onClick={onRetry}>重试</Button></> : indexLoading ? "正在读取最近更新…" : noteCount === 0 ? "还没有文档" : "暂无最近更新"}</p>}
      </div>
    </article>
  );
}
