import { useEffect, useLayoutEffect, useRef, useState, type Ref } from "react";
import { Button } from "@orbis/ui/button";
import { cn } from "@orbis/ui/cn";
import { X } from "@orbis/ui/icons";
import { LoadingState } from "../../shared/ui/LoadingState";
import { CommentForm, CommentItem, CommentQuote, type DocumentCommentsProps } from "./DocumentComments";
import { useComments, useCreateComment, useOpenAnchoredComments } from "./queries";
import type { DiscussionTarget, DocumentComment } from "./schemas";

export type SelectionPanelProps = DocumentCommentsProps & {
  target: DiscussionTarget;
  railRef?: Ref<HTMLElement>;
  canComment: boolean;
  onCreated: (comment: DocumentComment) => void;
  onClose: () => void;
};

export default function SelectionCommentPanel({
  noteId, target, railRef, currentUserId, canManage, canComment, onClose, onLocate, onCreated, docked, panelId, viewportHeight,
}: SelectionPanelProps & { docked: boolean; panelId?: string; viewportHeight?: number }) {
  const panel = useRef<HTMLDivElement>(null);
  const create = useCreateComment(noteId);
  const query = useComments(noteId);
  const anchors = useOpenAnchoredComments(noteId);
  const [recent, setRecent] = useState<DocumentComment[]>([]);
  const draft = "anchor" in target ? target.anchor : null;
  const selected = "comments" in target ? target.comments : [];
  // 主动展开时直接列出讨论。划词或点高亮时，卡片随原文对齐。
  const browsing = !draft && !selected.length;
  const aligned = docked && !browsing;
  const all = new Map<string, DocumentComment>();
  for (const item of [...selected, ...(anchors.data ?? []), ...(query.data?.pages.flatMap(p => p.items) ?? []), ...recent]) {
    if ((all.get(item.id)?.version ?? 0) <= item.version) all.set(item.id, item);
  }
  const focused = new Set(selected.map(c => c.id));
  const threads = [...all.values()].filter(c => c.anchor && !c.parent_id && (!c.is_resolved || focused.has(c.id)));
  const threadIds = threads.map(item => item.id).join(",");
  const replies = new Map<string, DocumentComment[]>();
  for (const comment of all.values()) {
    if (comment.parent_id) {
      const items = replies.get(comment.parent_id) ?? [];
      items.push(comment);
      replies.set(comment.parent_id, items);
    }
  }

  useEffect(() => {
    if (!browsing || docked) return;
    function dismiss(event: Event) {
      const rail = panel.current?.parentElement;
      if (!rail || !(event.target instanceof Element) || rail.contains(event.target) ||
          event.target.closest(".editor-comment-toggle") || rail.querySelector("textarea")) return;
      onClose();
    }
    function escape(event: KeyboardEvent) {
      if (event.key === "Escape" && !event.defaultPrevented && !event.isComposing) onClose();
    }
    document.addEventListener("pointerdown", dismiss);
    document.addEventListener("keydown", escape);
    return () => {
      document.removeEventListener("pointerdown", dismiss);
      document.removeEventListener("keydown", escape);
    };
  }, [browsing, docked, onClose]);

  useLayoutEffect(() => {
    const body = panel.current;
    if (!body || browsing) return;
    const focus = body.querySelector<HTMLElement>("textarea, [aria-label='选中的评论']");
    focus?.focus({ preventScroll: true });
    const scroll = body.closest<HTMLElement>(".document-scroll-region");
    if (!scroll) return;
    // 展开侧栏会使正文重排，必要时把引文移回可见区域，避免输入框遮住选区。
    const frame = requestAnimationFrame(() => {
      const mark = scroll.querySelector(".orbis-comment-active");
      if (!mark) return;
      const rect = mark.getBoundingClientRect();
      const bounds = scroll.getBoundingClientRect();
      const bottom = docked ? bounds.bottom - 200 : body.parentElement!.getBoundingClientRect().top;
      if (rect.top < bounds.top + 60 || rect.bottom > bottom) {
        scroll.scrollTop += rect.top - bounds.top - Math.max(64, (bottom - bounds.top) / 3);
      }
    });
    return () => cancelAnimationFrame(frame);
  }, [target, docked, browsing]);

  // 卡片与正文共用滚动容器。只在标记、正文或卡片尺寸变化时测量，滚动不逐帧重排。
  useLayoutEffect(() => {
    const body = panel.current;
    const editor = body?.closest(".editor-layout")?.querySelector(".ProseMirror");
    if (!body || !editor || !aligned) return;
    const cards = Array.from(body.querySelectorAll<HTMLElement>(":scope > [data-thread]"));
    let frame = 0;
    const align = () => {
      frame = 0;
      const top = body.getBoundingClientRect().top;
      const marks = new Map<string, number>();
      for (const mark of editor.querySelectorAll<HTMLElement>(".orbis-comment-active, .orbis-comment-highlight")) {
        const key = mark.dataset.commentId ?? "draft";
        const position = mark.getBoundingClientRect().top - top;
        if (!marks.has(key)) marks.set(key, position);
        if (draft && mark.classList.contains("orbis-comment-active") && !marks.has("draft")) marks.set("draft", position);
      }
      const rows = cards.map(card => ({
        card, height: card.offsetHeight, y: marks.get(card.dataset.thread!) ?? 0,
      })).sort((a, b) => a.y - b.y);
      let bottom = 0;
      rows.forEach(({ card, y, height }, order) => {
        card.style.order = String(order);
        card.style.marginTop = Math.max(0, y - bottom) + "px";
        bottom = Math.max(bottom, y) + height + 12;
      });
    };
    const schedule = () => { if (!frame) frame = requestAnimationFrame(align); };
    const observer = new ResizeObserver(schedule);
    observer.observe(editor);
    cards.forEach(card => observer.observe(card));
    const marks = new MutationObserver(schedule);
    marks.observe(editor, { subtree: true, childList: true, attributes: true, attributeFilter: ["data-comment-id"] });
    align();
    return () => {
      observer.disconnect();
      marks.disconnect();
      cancelAnimationFrame(frame);
      for (const card of cards) {
        card.style.removeProperty("margin-top");
        card.style.removeProperty("order");
      }
    };
  }, [aligned, target, threadIds]);

  function renderItem(comment: DocumentComment) {
    return <CommentItem inRail key={comment.id} comment={comment} currentUserId={currentUserId} canManage={canManage}
      canComment={canComment} parent={comment.parent_id ? all.get(comment.parent_id) : undefined}
      focused={focused.has(comment.id)} onLocate={onLocate}
      onChanged={next => setRecent(items => [...items.filter(item => item.id !== next.id), next])} />;
  }

  const sideHeight = viewportHeight ? Math.max(0, viewportHeight - 16) : undefined;
  return <aside id={panelId} ref={railRef} role="dialog" aria-label="评论与历史"
    style={{ height: docked && !aligned ? sideHeight : undefined, maxHeight: !docked && sideHeight ? `min(60dvh, ${sideHeight}px)` : undefined }}
    onKeyDown={event => { if (event.key === "Escape" && !event.nativeEvent.isComposing && !create.isPending) onClose(); }}
    className={cn("editor-comments z-10 flex min-h-0 min-w-0 flex-col bg-card text-card-foreground",
      !aligned && "motion-safe:animate-in motion-safe:fade-in-0 motion-safe:duration-100",
      docked && "ps-1 pe-3",
      docked && (aligned ? "self-stretch" : "sticky top-2 py-2"),
      !docked && "z-20 max-h-[60dvh] border border-border px-2 py-2 shadow-lg",
      !docked && (!draft
        ? "sticky top-1 me-2 w-72 max-w-[calc(100cqi-16px)] justify-self-end rounded-xl"
        : "fixed inset-x-0 bottom-0 rounded-t-xl pb-[max(12px,env(safe-area-inset-bottom))]"))}>
    {!docked && !browsing && <Button className="shrink-0 self-end" variant="ghost" size="icon" aria-label="关闭评论与历史" disabled={create.isPending} onClick={onClose}><X aria-hidden="true" /></Button>}
    <div ref={panel} className={cn("flex min-h-0 flex-col gap-3 px-1 pb-4 [&>*]:shrink-0 [&_blockquote]:border-muted-foreground/40 [&_blockquote]:ps-2 [&_blockquote]:text-[13px] [&_blockquote]:leading-5 [&_blockquote]:mt-0", !aligned && "overflow-y-auto overscroll-contain scrollbar-none")}>
      {!draft && !threads.length && (anchors.isPending ? <LoadingState label="正在加载评论…" compact />
        : anchors.isError ? <Button variant="ghost" onClick={() => void anchors.refetch()}>重试加载划词评论</Button>
        : <p className="px-2 py-3 text-[13px] text-muted-foreground">暂无划词评论</p>)}
      {draft && canComment && <div data-thread="draft" className="rounded-xl border border-border border-t-2 border-t-status-warning bg-card p-3 shadow-sm">
        <CommentQuote anchor={draft} />
        <CommentForm label="评论所选文字" submitLabel="发表评论" onCancel={onClose}
          onSubmit={async body => { onCreated(await create.mutateAsync({ body, anchor: draft })); }} />
      </div>}
      {threads.map(item => <div key={item.id} data-thread={item.id} className={cn("rounded-xl border border-border bg-card px-3 [&>article]:py-3 [&>article:first-child]:border-t-0 [&_blockquote]:line-clamp-3 [&_blockquote]:text-xs",
        focused.has(item.id) && "border-t-2 border-t-status-warning shadow-sm")}>
        {renderItem(item)}
        {replies.get(item.id)?.map(renderItem)}
      </div>)}
      {query.isError && <Button variant="ghost" onClick={() => void query.refetch()}>重试加载评论</Button>}
      {query.hasNextPage && <Button variant="ghost" className="order-last" disabled={query.isFetchingNextPage} onClick={() => void query.fetchNextPage()}>加载更多评论</Button>}
    </div>
  </aside>;
}
