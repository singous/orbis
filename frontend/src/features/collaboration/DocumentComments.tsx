import { useContext, useState, type FormEvent, type Ref, type RefObject } from "react";
import { Avatar, AvatarFallback } from "@orbis/ui/avatar";
import { identityColor } from "../../shared/ui/UserAvatar";
import { Badge } from "@orbis/ui/badge";
import { Button } from "@orbis/ui/button";
import { Spinner } from "@orbis/ui/spinner";
import { Textarea } from "@orbis/ui/textarea";
import { reportError } from "../../shared/api/request-feedback";
import { DocumentAccessContext } from "../../shared/auth/use-auth-request";
import { LoadingState } from "../../shared/ui/LoadingState";
import {
  collaborationActionsClassName, collaborationEmptyClassName, collaborationFormClassName,
  collaborationLabelClassName, collaborationTextareaClassName, collaborationHintClassName,
} from "./collaboration-styles";
import { useComments, useCreateComment, useUpdateComment } from "./queries";
import type { CommentAnchor, DiscussionTarget, DocumentComment } from "./schemas";

export type DocumentCommentsProps = {
  noteId: string;
  currentUserId: string;
  canManage: boolean;
  target?: DiscussionTarget;
  focusTarget?: RefObject<HTMLElement | null>;
  onLocate?: (anchor: CommentAnchor) => Promise<boolean>;
};

const MAX_COMMENT_LENGTH = 10_000;
const timestamp = new Intl.DateTimeFormat("zh-CN", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Shanghai" });

export function CommentQuote({ anchor }: { anchor: CommentAnchor }) {
  return <blockquote className="my-2 max-h-32 overflow-auto border-s-2 border-primary ps-3 text-sm whitespace-pre-wrap wrap-anywhere text-muted-foreground">
    {anchor.parts.map(part => part.quote).join("\n")}
  </blockquote>;
}

type FormProps = {
  label: string;
  submitLabel: string;
  initialBody?: string;
  onSubmit: (body: string) => Promise<void>;
  onCancel?: () => void;
  inputRef?: Ref<HTMLTextAreaElement>;
};

export function CommentForm({ label, submitLabel, initialBody = "", onSubmit, onCancel, inputRef }: FormProps) {
  const [body, setBody] = useState(initialBody);
  const [pending, setPending] = useState(false);

  async function submit(event: FormEvent) {
    event.preventDefault();
    const trimmed = body.trim();
    if (!trimmed || pending) return;
    setPending(true);
    try {
      await onSubmit(trimmed);
      setBody("");
    } catch (error) {
      reportError(error);
    } finally {
      setPending(false);
    }
  }

  return <form className={collaborationFormClassName} onSubmit={submit}>
    <label className={collaborationLabelClassName}>
      <span>{label}</span>
      <Textarea ref={inputRef} className={collaborationTextareaClassName} aria-label={label} value={body}
        onChange={event => setBody(event.target.value)} maxLength={MAX_COMMENT_LENGTH} rows={3} disabled={pending} required />
    </label>
    <div className={collaborationActionsClassName}>
      <Button type="submit" disabled={pending || !body.trim()}>{pending ? "正在提交…" : submitLabel}</Button>
      {onCancel && <Button variant="secondary" type="button" disabled={pending} onClick={onCancel}>取消</Button>}
    </div>
  </form>;
}

type ItemProps = Pick<DocumentCommentsProps, "currentUserId" | "canManage" | "onLocate"> & {
  comment: DocumentComment;
  parent?: DocumentComment;
  canComment: boolean;
  focused: boolean;
  inRail?: boolean;
  focusTarget?: RefObject<HTMLElement | null>;
  onChanged: (comment: DocumentComment) => void;
};

export function CommentItem({ comment, parent, currentUserId, canManage, canComment, focused, focusTarget, onChanged, onLocate, inRail }: ItemProps) {
  const [editingVersion, setEditingVersion] = useState<number | null>(null);
  const [replying, setReplying] = useState(false);
  const [missingQuote, setMissingQuote] = useState(false);
  const update = useUpdateComment(comment.note_id);
  const create = useCreateComment(comment.note_id);
  const isAuthor = currentUserId === comment.author_id;
  const busy = update.isPending || create.isPending;

  async function toggleResolved() {
    try {
      onChanged(await update.mutateAsync({ commentId: comment.id, expected_version: comment.version, is_resolved: !comment.is_resolved }));
    } catch (error) { reportError(error); }
  }

  async function locate() {
    if (!comment.anchor || !onLocate) return;
    try { setMissingQuote(!await onLocate(comment.anchor)); }
    catch (error) { reportError(error); }
  }

  return <article ref={focused ? focusTarget : undefined} tabIndex={focused ? -1 : undefined} aria-label={focused ? "选中的评论" : undefined}
    className={`border-t border-border py-5 [&>form]:mt-3 ${comment.parent_id ? "ms-4.5 border-s-2 ps-3.5" : ""}`}>
    {comment.parent_id && <div className="mb-2.5 wrap-anywhere text-xs text-muted-foreground">
      回复 {parent?.author_name ?? "讨论"}{parent ? `：${parent.body.slice(0, 60)}` : "（原评论尚未加载）"}
    </div>}
    {inRail && comment.anchor && <CommentQuote anchor={comment.anchor} />}
    <header className="flex flex-wrap items-center gap-2 text-xs">
      {inRail && <Avatar size="sm" aria-hidden="true">
        <AvatarFallback style={identityColor(comment.author_id)} className="bg-[color-mix(in_oklab,var(--identity-color)_14%,var(--card))] text-[color:var(--identity-color)]">
          {Array.from(comment.author_name)[0]}
        </AvatarFallback>
      </Avatar>}
      <strong>{comment.author_name}</strong>
      <time className="text-muted-foreground" dateTime={new Date(comment.created_at_ms).toISOString()} title="UTC+8">
        {timestamp.format(comment.created_at_ms)}
      </time>
      {comment.is_resolved && <Badge variant="secondary">已解决</Badge>}
    </header>
    {comment.anchor && <>
      {!inRail && <CommentQuote anchor={comment.anchor} />}
      {!inRail && onLocate && <Button type="button" variant="link" size="sm" onClick={locate}>定位原文</Button>}
      {missingQuote && <p role="status" className="text-xs text-muted-foreground">当前正文已无法定位这段引文。</p>}
    </>}
    {editingVersion !== null
      ? <CommentForm label="编辑评论正文" submitLabel="保存评论" initialBody={comment.body} onCancel={() => setEditingVersion(null)}
          onSubmit={async body => {
            onChanged(await update.mutateAsync({ commentId: comment.id, expected_version: editingVersion, body }));
            setEditingVersion(null);
          }} />
      : <p className="mt-3 mb-1.75 whitespace-pre-wrap wrap-anywhere text-sm">{comment.body}</p>}
    {inRail && comment.anchor && onLocate && <Button type="button" size="xs" variant="link" onClick={locate}>定位原文</Button>}
    {canComment && <div className={collaborationActionsClassName}>
      <Button size="sm" type="button" aria-label="回复评论" variant="link" disabled={busy}
        onClick={() => { setEditingVersion(null); setReplying(!replying); }}>回复</Button>
      {isAuthor && <Button size="sm" type="button" aria-label="编辑评论" variant="link" disabled={busy}
        onClick={() => { setReplying(false); setEditingVersion(comment.version); }}>编辑</Button>}
      {(isAuthor || canManage) && <Button size="sm" type="button" disabled={busy} onClick={toggleResolved} variant="link">
        {comment.is_resolved ? "重新打开讨论" : "解决讨论"}
      </Button>}
    </div>}
    {replying && <CommentForm label="回复内容" submitLabel="发送回复" onCancel={() => setReplying(false)}
      onSubmit={async body => {
        onChanged(await create.mutateAsync({ body, parent_id: comment.id }));
        setReplying(false);
      }} />}
  </article>;
}

export function DocumentComments({ noteId, canManage, currentUserId, target, onLocate, focusTarget }: DocumentCommentsProps) {
  const query = useComments(noteId);
  const create = useCreateComment(noteId);
  const canComment = useContext(DocumentAccessContext)?.role !== "viewer";
  const [anchor, setAnchor] = useState(target && "anchor" in target ? target.anchor : undefined);
  const focused = target && "comments" in target ? target.comments : [];
  const [recent, setRecent] = useState<DocumentComment[]>([]);

  // A newly posted or highlighted comment may be on a later page. Merge by ID
  // and version so loading that page or refetching never duplicates a thread.
  const byId = new Map<string, DocumentComment>();
  for (const item of [...focused, ...(query.data?.pages.flatMap(page => page.items) ?? []), ...recent]) {
    if ((byId.get(item.id)?.version ?? 0) <= item.version) byId.set(item.id, item);
  }
  function remember(comment: DocumentComment) {
    setRecent(current => [...current.filter(item => item.id !== comment.id), comment]);
  }

  return <section aria-label="文档评论" className="grid gap-5">
    {canComment && <div className="grid gap-3">
      {anchor ? <CommentQuote anchor={anchor} /> : <p className={collaborationHintClassName}>在这里评论整篇文档。选中正文中的文字，可以针对原文发表评论。</p>}
      <CommentForm inputRef={anchor && focusTarget ? element => { focusTarget.current = element; } : undefined}
        key={anchor ? "selection" : "document"} label={anchor ? "评论所选文字" : "新评论"} submitLabel="发表评论"
        onCancel={anchor ? () => setAnchor(undefined) : undefined}
        onSubmit={async body => {
          remember(await create.mutateAsync(anchor ? { body, anchor } : { body }));
          setAnchor(undefined);
        }} />
    </div>}
    {query.isPending && <LoadingState label="正在加载评论…" compact />}
    {query.isError && <Button variant="secondary" type="button" onClick={() => void query.refetch()}>重试加载评论</Button>}
    {query.isSuccess && !byId.size && <p className={collaborationEmptyClassName}>暂无评论{canComment ? "，写下第一条想法。" : "。"}</p>}
    <div className="collaboration-comments">
      {[...byId.values()].map(comment => <CommentItem key={comment.id} comment={comment} focused={focused.some(item => item.id === comment.id)} focusTarget={focused[0]?.id === comment.id ? focusTarget : undefined}
        parent={comment.parent_id ? byId.get(comment.parent_id) : undefined} currentUserId={currentUserId}
        canManage={canManage} canComment={canComment} onChanged={remember} onLocate={onLocate} />)}
    </div>
    {query.hasNextPage && <Button variant="secondary" type="button" disabled={query.isFetchingNextPage}
      onClick={() => void query.fetchNextPage()} aria-busy={query.isFetchingNextPage || undefined}>
      {query.isFetchingNextPage && <Spinner aria-hidden="true" />}{query.isFetchingNextPage ? "正在加载…" : "加载更多评论"}
    </Button>}
  </section>;
}
