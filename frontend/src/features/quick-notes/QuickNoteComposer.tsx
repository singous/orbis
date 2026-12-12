import { Badge } from "@orbis/ui/badge";
import { Spinner } from "@orbis/ui/spinner";
import { cn } from "@orbis/ui/cn";
import { cardVariants } from "@orbis/ui/card";
import { reportError } from "../../shared/api/request-feedback";
import { useEffect, useRef, useState } from "react";
import { ApiError } from "../../shared/api/api-client";
import { useAuthRequest } from "../../shared/auth/use-auth-request";
import { Button } from "@orbis/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@orbis/ui/popover";
import { Maximize2, Minimize2, Tag as TagIcon } from "@orbis/ui/icons";
import { Plus, X } from "../../shared/ui/icons";
import { saveQuickNote, type QuickNote, type QuickNoteTag } from "./api";
import { draftKey, freshDraft, hasNoteContent, pendingWrite, readDraft, removeDraft, writeDraft, type QuickNoteDraft } from "./draft";
import { QuickNoteEditor } from "./QuickNoteEditor";
import { homeCardClassName } from "../home/HomeLayout";

// 弹窗挂在工作区外，沿用视口断点。页内编辑器跟随文档栏实际宽度。
const editorHeight = {
  base: "[--ob-quick-note-editor-min-height:320px] [--ob-quick-note-editor-max-height:calc(100dvh-380px)]",
  default: "@max-ob-notes/document-area:[--ob-quick-note-editor-min-height:220px] @max-ob-notes/document-area:[--ob-quick-note-editor-max-height:420px]",
  dialog: "[@media(max-width:1100px)]:[--ob-quick-note-editor-min-height:220px] [@media(max-width:1100px)]:[--ob-quick-note-editor-max-height:420px]",
  expanded: "[--ob-quick-note-editor-min-height:calc(100dvh-380px)] [--ob-quick-note-editor-max-height:none]",
};

export function QuickNoteComposer({ userId, workspaceId, note, tags, onSaved, onManageTags, canEdit, expanded, onToggleExpanded, appearance = "default" }: {
  userId: string; workspaceId: string; note?: QuickNote; tags: QuickNoteTag[]; onSaved: (note: QuickNote) => void;
  onManageTags: () => void; canEdit: boolean; expanded?: boolean; onToggleExpanded?: () => void; appearance?: "default" | "home" | "dialog";
}) {
  const auth = useAuthRequest();
  const key = draftKey(userId, workspaceId, note?.id);
  const [draft, setDraft] = useState(() => readDraft(key, freshDraft(note)));
  const current = useRef(draft);
  const [editorKey, setEditorKey] = useState(0);
  const [saving, setSaving] = useState(false);
  const saveLock = useRef(false);
  const [uploading, setUploading] = useState(false);

  const [conflict, setConflict] = useState(false);
  const [persisted, setPersisted] = useState(true);
  const storageFailed = useRef(false);
  const [saved, setSaved] = useState(false);
  const mounted = useRef(true);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  function update(next: QuickNoteDraft) {
    current.current = next; setDraft(next);
    const stored = writeDraft(key, next);
    if (!stored && !storageFailed.current) reportError("本机草稿保存失败，请保留页面并提交记录");
    storageFailed.current = !stored;
    setPersisted(stored);
    setSaved(value => value && !hasNoteContent(next.blocks) && next.tag_ids.length === 0);
  }
  const locked = !canEdit || saving || Boolean(draft.pending);
  useEffect(() => {
    if (persisted) return;
    const preventLoss = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = ""; };
    window.addEventListener("beforeunload", preventLoss);
    return () => window.removeEventListener("beforeunload", preventLoss);
  }, [persisted]);

  async function submit(asNew = false) {
    if (saveLock.current || uploading || !canEdit || !hasNoteContent(current.current.blocks)) return;
    saveLock.current = true; setSaving(true);
    const initial = asNew ? { ...current.current, as_new: true, expected_version: 0, pending: null } : current.current;
    const pending = pendingWrite(initial);
    const submitting = { ...initial, pending };
    update(submitting);
    try {
      const result = await saveQuickNote(auth, submitting.as_new ? null : submitting.note_id, pending);
      // Another tab may have newer unsent text under this draft key.
      try { if (localStorage.getItem(key) === JSON.stringify(submitting)) removeDraft(key); } catch { /* A successful server receipt remains recoverable. */ }
      if (!mounted.current) return;
      const next = freshDraft(); current.current = next; setDraft(next); setEditorKey(value => value + 1);
      storageFailed.current = false;
      setPersisted(true); setConflict(false); setSaved(true); onSaved(result);
    } catch (error) {
      if (!mounted.current) return;
      const rejected = error instanceof ApiError && error.status >= 400 && error.status < 500 && ![408, 429].includes(error.status);
      if (rejected) update({ ...submitting, pending: null });
      setConflict(error instanceof ApiError && ["QUICK_NOTE_VERSION_CONFLICT", "QUICK_NOTE_DELETED"].includes(error.code));
      reportError(error);
    } finally { saveLock.current = false; if (mounted.current) setSaving(false); }
  }
  const hasContent = hasNoteContent(draft.blocks);
  const saveStatus = saved ? "已记下" : !persisted || draft.pending || hasContent ? "未保存" : "";
  const tagPicker = <Popover><PopoverTrigger render={<Button variant="outline" size="sm" />} className="quick-note-tag-picker" aria-label="添加标签"><TagIcon aria-hidden="true" />添加标签</PopoverTrigger><PopoverContent className="quick-note-tag-options max-h-64 overflow-y-auto" aria-label="标签选项">
    {tags.filter(tag => !draft.tag_ids.includes(tag.id)).map(tag => <Button key={tag.id} className="h-auto w-full justify-start whitespace-normal" type="button" disabled={locked || draft.tag_ids.length >= 20} onClick={() => update({ ...draft, tag_ids: [...draft.tag_ids, tag.id] })} variant="ghost">{tag.name}</Button>)}
    <Button className="w-full justify-start" type="button" disabled={locked} onClick={onManageTags} variant="ghost"><Plus aria-hidden="true" />管理标签</Button>
  </PopoverContent></Popover>;
  const saveButton = <Button variant="default" className="ms-auto" disabled={(saving) || (!canEdit || !hasContent || uploading)} onClick={() => void submit(conflict)} focusableWhenDisabled={(saving) && !(!canEdit || !hasContent || uploading)} aria-busy={saving || undefined}>{saving ? <Spinner aria-hidden="true" /> : null}{saving ? "正在保存" : conflict ? "将当前内容另存为新记录" : draft.pending ? "重试保存" : note ? "保存修改" : "记一下"}</Button>;
  return <section
    className={cn(
      "quick-note-composer min-w-0",
      expanded && "is-expanded",
      appearance !== "home" && (expanded ? editorHeight.expanded : [editorHeight.base, editorHeight[appearance]]),
      appearance === "home" && homeCardClassName,
      appearance === "home" && "home-note-composer relative top-auto flex flex-col focus-within:border-ring/50",
      appearance === "default" && cardVariants({ className: "rounded-xl border border-transparent focus-within:border-ring/55 @ob-notes/document-area:sticky @ob-notes/document-area:top-4 @ob-notes/document-area:max-h-full @ob-notes/document-area:overflow-y-auto" }),
      appearance === "dialog" && "static rounded-xl border-0 bg-card shadow-none",
    )}
    data-home-composer={appearance === "home" || undefined}
    aria-label={note ? "编辑随手记" : "快速记录"}
  >
    <header className={appearance === "home" ? "quick-note-composer-heading mb-4 flex items-center justify-between gap-3 p-0 text-sm text-muted-foreground" : cn("quick-note-composer-heading flex items-center justify-between gap-3 px-4 pt-3 text-[15px] font-semibold text-foreground", appearance === "dialog" && "hidden")}>{appearance === "home" ? <h2 className="m-0 text-[17px] font-semibold tracking-tight text-foreground">快速记录</h2> : <span>{note ? "编辑记录" : "快速记录"}</span>}{onToggleExpanded ? <Button size="icon-sm" type="button" title={expanded ? "退出全屏" : "展开编辑区"} aria-label={expanded ? "退出全屏" : "展开编辑区"} onClick={onToggleExpanded} variant="ghost">{expanded ? <Minimize2 size={16} /> : <Maximize2 size={16} />}</Button> : null}</header>
    <QuickNoteEditor key={editorKey} initialValue={draft.blocks} disabled={locked} onBusy={setUploading} onError={reportError} onChange={blocks => update({ ...current.current, blocks })} onSubmit={() => void submit(conflict)} homeActions={appearance === "home" ? <>{tagPicker}{saveButton}</> : undefined} />
    <div className={appearance === "home" ? "quick-note-composer-tags order-3 flex flex-wrap items-center gap-2 border-0 p-0 [&:not(:empty)]:pt-3" : "quick-note-composer-tags flex flex-wrap items-center gap-2 border-t border-transparent px-4 not-empty:pt-3"}>
      {draft.tag_ids.map(id => <span className={cn("quick-note-selected-tag inline-flex max-w-full items-center", appearance === "home" && "[&_svg]:size-4")} key={id}><Badge variant="info">{tags.find(tag => tag.id === id)?.name ?? "已移除标签"}</Badge><Button size="icon-sm" type="button" disabled={locked} aria-label={`移除标签 ${tags.find(tag => tag.id === id)?.name ?? "已移除标签"}`} onClick={() => update({ ...draft, tag_ids: draft.tag_ids.filter(tag => tag !== id) })} variant="ghost"><X size={12} /></Button></span>)}
    </div>
    {appearance === "home" ? (
      <div className="quick-note-save-status absolute end-4 top-4 text-xs leading-5 text-muted-foreground min-[541px]:end-6 min-[541px]:top-6" aria-live="polite">
        {saveStatus}
      </div>
    ) : (
      <footer className="quick-note-composer-footer flex flex-wrap items-center gap-x-3 gap-y-2 px-4 py-3">
        {tagPicker}
        <span className="quick-note-save-status text-xs leading-5 text-muted-foreground" aria-live="polite">{saveStatus}</span>
        {saveButton}
      </footer>
    )}
    {!canEdit ? <p className="quick-note-hint text-xs leading-5 text-(--muted-foreground)">当前工作空间角色没有编辑权限。</p> : null}

  </section>;
}
