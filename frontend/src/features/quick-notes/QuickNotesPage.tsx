import { Badge } from "@orbis/ui/badge";
import { SearchField } from "@orbis/ui/search-field";
import { Spinner } from "@orbis/ui/spinner";
import { cn } from "@orbis/ui/cn";
import { documentColumnClassName } from "../../shared/ui/PageContainer";
import { PageHeader } from "../../shared/ui/PageHeader";
import { Card } from "@orbis/ui/card";
import { reportError } from "../../shared/api/request-feedback";
import { newUUID } from "../../shared/ids";
import { useEffect, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useStore } from "zustand";
import { ArrowLeft, StickyNote, Tag, Tags, Layers, LayoutGrid, List } from "@orbis/ui/icons";
import { ToggleGroup, ToggleGroupItem } from "@orbis/ui/toggle-group";
import { authStore, getAuthSessionKey } from "../../shared/auth/auth-store";
import { useAuthRequest } from "../../shared/auth/use-auth-request";
import { ApiError } from "../../shared/api/api-client";
import { Button } from "@orbis/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@orbis/ui/dialog";
import { Combobox } from "@orbis/ui/combobox";
import { ChevronDown, Pencil, Pin, Trash2, ArchiveRestore } from "../../shared/ui/icons";
import { Empty } from "@orbis/ui/empty";
import { LoadingState } from "../../shared/ui/LoadingState";
import { DocumentShell } from "../documents/DocumentShell";
import { ContentRenderer } from "../content/ContentRenderer";
import { FileContentContext } from "../files/FileContent";
import { useManagedFiles } from "../files/use-managed-files";
import { canMutateWorkspaceContent } from "../workspace/capabilities";
import { useQuickNoteFeed } from "./use-quick-note-feed";
import { patchQuickNote, type NoteFilter, type QuickNote, type QuickNoteTag } from "./api";
import { quickNoteTagsQueryOptions, quickNoteSummaryQueryOptions } from "./metadata-queries";
import { editorBlocks } from "./QuickNoteEditor";
import { QuickNoteComposer } from "./QuickNoteComposer";
import { QuickNoteTags } from "./QuickNoteTags";

const sortOptions = [{ value: "updated", label: "最近更新" }, { value: "created", label: "最近创建" }] as const;

const tagFilterClassName = "h-auto min-h-8 max-w-full gap-1.5 px-3 py-1.5 whitespace-normal wrap-anywhere";
const viewOptions = [
  { value: "list", label: "列表视图", Icon: List },
  { value: "cards", label: "卡片视图", Icon: LayoutGrid },
] as const;

const noteTime = new Intl.DateTimeFormat("zh-CN", { timeZone: "Asia/Shanghai", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hour12: false });

function NoteCard({ note, tags, canEdit, disabled, onEdit, onPatch }: { note: QuickNote; tags: QuickNoteTag[]; canEdit: boolean; disabled: boolean; onEdit: () => void; onPatch: (change: { is_pinned?: boolean; is_deleted?: boolean }) => void }) {
  const [expanded, setExpanded] = useState(false);
  const content = useRef<HTMLDivElement>(null);
  const [overflow, setOverflow] = useState(false);
  useEffect(() => {
    const element = content.current; if (!element) return;
    const measure = () => setOverflow(element.scrollHeight > 320);
      measure(); const observer = new ResizeObserver(measure); observer.observe(element); if (element.firstElementChild) observer.observe(element.firstElementChild); return () => observer.disconnect();
  }, [note.blocks]);
  const actions = note.deleted_at_ms !== null ? [
    { id: "restore", label: "恢复记录", Icon: ArchiveRestore, run: () => onPatch({ is_deleted: false }) },
  ] : [
    { id: "edit", label: "编辑记录", Icon: Pencil, run: onEdit },
    { id: "pin", label: note.is_pinned ? "取消置顶" : "置顶记录", Icon: Pin, run: () => onPatch({ is_pinned: !note.is_pinned }) },
    { id: "archive", label: "移入回收站", Icon: Trash2, run: () => onPatch({ is_deleted: true }) },
  ];
  // 截断高度与上面的溢出测量保持相同像素值，缩放后也保留展开入口。
  return <Card render={<article />} className="quick-note-card border border-transparent px-6 py-4 [@media(max-width:650px)]:px-4" aria-label="随手记记录">
    <header className="quick-note-card-heading mb-4 flex flex-wrap items-center gap-2 text-xs leading-5 text-(--muted-foreground)"><time dateTime={new Date(note.updated_at_ms).toISOString()}>更新于 {noteTime.format(note.updated_at_ms)}</time>{note.is_pinned ? <Pin aria-label="已置顶" size={14} /> : null}
      {canEdit ? <div className="quick-note-card-actions ms-auto flex items-center gap-0.5 text-muted-foreground">{actions.map(({ id, label, Icon, run }) => <Button key={id} size="icon-sm" disabled={disabled} aria-label={label} title={label} onClick={run} variant="ghost"><Icon size={15} /></Button>)}</div> : null}
    </header>
    <div className={cn("quick-note-card-content quick-note-content overflow-hidden text-sm leading-(--ob-prose-body-leading) wrap-anywhere", expanded ? "max-h-none" : "max-h-[320px]")} ref={content}><ContentRenderer blocks={editorBlocks(note.blocks)} /></div>
    <footer className="quick-note-card-footer mt-3 flex items-end justify-between gap-2"><div className="quick-note-card-tags flex min-w-0 flex-wrap gap-1">{note.tag_ids.map(id => <Badge key={id} className="h-auto max-w-full wrap-anywhere" variant="info">{tags.find(tag => tag.id === id)?.name ?? "标签"}</Badge>)}</div>{overflow || expanded ? <Button size="sm" aria-expanded={expanded} onClick={() => setExpanded(value => !value)} variant="ghost"><ChevronDown size={14} />{expanded ? "收起" : "展开"}</Button> : null}</footer>
  </Card>;
}

type PendingPatch = { id: string; body: { operation_id: string; expected_version: number; is_pinned?: boolean; is_deleted?: boolean } };
function QuickNotesWorkspace() {
  const auth = useAuthRequest();
  const sessionKey = useStore(authStore, getAuthSessionKey);
  const user = useStore(authStore, state => state.user)!;
  const workspace = useStore(authStore, state => state.workspace)!;
  const canEdit = canMutateWorkspaceContent(workspace);
  const files = useManagedFiles("/quick-note-assets");
  const queryClient = useQueryClient();
  const prefix = ["quick-notes", sessionKey];
  const [filter, setFilter] = useState<NoteFilter>({ q: "", tag: "", sort: "updated", deleted: false });
  const [search, setSearch] = useState("");
  const [view, setView] = useState<"list" | "cards">("list");
  const [tagManager, setTagManager] = useState(false);
  const [editing, setEditing] = useState<QuickNote | null>(null);
  const [expanded, setExpanded] = useState(false);
  const [patch, setPatch] = useState<PendingPatch | null>(null);
  const [patching, setPatching] = useState(false);
  const patchLock = useRef(false);

  useEffect(() => { const timer = setTimeout(() => setFilter(value => ({ ...value, q: search })), 250); return () => clearTimeout(timer); }, [search]);
  useEffect(() => { if (!expanded) return; const close = (event: KeyboardEvent) => { if (event.key === "Escape") setExpanded(false); }; window.addEventListener("keydown", close); return () => window.removeEventListener("keydown", close); }, [expanded]);
  const tags = useQuery(quickNoteTagsQueryOptions(auth, sessionKey));
  const summary = useQuery(quickNoteSummaryQueryOptions(auth, sessionKey));
  const tagItems = tags.data?.items ?? [];
  const { notes, filterTags, countsPending, countsError } = useQuickNoteFeed(auth, sessionKey, filter, tagItems);
  const total = filter.deleted ? summary.data?.deleted : summary.data?.total;
  // 仅在标签数据确认失效后清空选择，保留搜索词和排序。
  const invalidTag = filter.tag && !filterTags.some(tag => tag.id === filter.tag);
  useEffect(() => {
    if (invalidTag && tags.isSuccess && !tags.isFetching && !countsPending && !countsError) {
      setFilter(current => ({ ...current, tag: "" }));
    }
  }, [invalidTag, tags.isSuccess, tags.isFetching, countsPending, countsError]);
  const items = [...new Map((notes.data?.pages.flatMap(page => page.items) ?? []).map(note => [note.id, note])).values()];
  const refresh = () => { void queryClient.invalidateQueries({ queryKey: prefix }); };
  async function runPatch(next: PendingPatch) {
    if (patchLock.current) return;
    patchLock.current = true; setPatch(next); setPatching(true);
    try { await patchQuickNote({ ...auth, feedback: { success: true } }, next.id, next.body); setPatch(null);  refresh(); }
    catch (error) { reportError(error); if (error instanceof ApiError && error.status < 500 && ![408, 429].includes(error.status)) { setPatch(null); refresh(); } }
    finally { patchLock.current = false; setPatching(false); }
  }
  function chooseTag(tag: string) { setFilter(value => ({ ...value, tag })); }
  return <DocumentShell>
    <div className={cn(
      documentColumnClassName,
      "quick-notes-page pb-6 @ob-notes/document-area:flex @ob-notes/document-area:h-dvh @ob-notes/document-area:flex-col max-[768px]:p-6 [@media(max-width:650px)]:p-4",
    )}>
      <PageHeader layout="compact" className="quick-notes-heading shrink-0" title="随手记" description="把零散的想法，留在这里" actions={<>
        {patch && !patching ? <Button onClick={() => void runPatch(patch)} variant="outline">重试操作</Button> : null}
        <ToggleGroup<"list" | "cards"> className="quick-notes-view" variant="filter" size="sm" spacing={1} aria-label="记录展示方式" value={[view]} onValueChange={([next]) => { if (next) setView(next); }}>
          {viewOptions.map(({ value, label, Icon }) => <ToggleGroupItem key={value} value={value} className="size-7 p-0" title={label} aria-label={label}><Icon size={17} /></ToggleGroupItem>)}
        </ToggleGroup>
      </>} />
      <div className={cn("quick-notes-layout grid items-start gap-6 @ob-notes/document-area:min-h-0 @ob-notes/document-area:flex-1 @ob-notes/document-area:grid-rows-[minmax(0,1fr)] [@media(max-width:650px)]:gap-4", expanded ? "grid-cols-1" : "grid-cols-[minmax(300px,.8fr)_minmax(0,1.2fr)] @max-ob-notes/document-area:grid-cols-1")}>
        <QuickNoteComposer userId={user.id} workspaceId={workspace.id} tags={tagItems} canEdit={canEdit} expanded={expanded} onToggleExpanded={() => setExpanded(value => !value)} onManageTags={() => setTagManager(true)} onSaved={() => { refresh(); setFilter(value => ({ ...value, q: "", tag: "", deleted: false })); setSearch(""); }} />
        <section className={cn("quick-notes-feed min-w-0", expanded ? "hidden" : "@ob-notes/document-area:flex @ob-notes/document-area:min-h-0 @ob-notes/document-area:flex-col @ob-notes/document-area:self-stretch")} aria-label="历史记录">
          <div className="quick-notes-filters mb-4 flex shrink-0 flex-wrap items-center gap-2">
            <SearchField
              className="quick-notes-search min-w-36 flex-1 max-[650px]:basis-full"
              type="text"
              aria-label="搜索随手记"
              placeholder="搜索记录…"
              maxLength={200}
              value={search}
              onValueChange={setSearch}
            />
            <Combobox<NoteFilter["sort"]>
              items={sortOptions}
              value={filter.sort}
              onValueChange={sort => { if (sort !== null) setFilter(current => ({ ...current, sort })); }}
              label="记录排序"
              size="sm"
              className="w-fit shrink-0 justify-start gap-1.5 bg-transparent hover:bg-secondary"
              popupProps={{ role: "region", "aria-label": "记录排序选项", className: "min-w-32" }}
            />
            <Button
              size="sm"
              variant="ghost"
              className="shrink-0 hover:bg-secondary"
              aria-label={filter.deleted ? "返回全部记录" : "查看回收站"}
              startIcon={filter.deleted ? <ArrowLeft /> : <Trash2 />}
              onClick={() => setFilter(current => ({ ...current, deleted: !current.deleted, tag: "" }))}
            >
              {filter.deleted ? "返回全部记录" : "回收站"}
            </Button>
          </div>
          <div className="quick-notes-tag-filters mb-4 flex shrink-0 flex-wrap items-center gap-2 @ob-notes/document-area:max-h-[25%] @ob-notes/document-area:overflow-y-auto @ob-notes/document-area:overscroll-contain">
            <ToggleGroup
              variant="filter"
              className="quick-notes-tag-toggle-group max-w-full flex-wrap justify-start"
              aria-label="按标签筛选"
              value={[filter.tag || "all"]}
              onValueChange={([tag]) => { if (tag) chooseTag(tag === "all" ? "" : tag); }}
            >
              <ToggleGroupItem value="all" className={tagFilterClassName}>
                <Layers aria-hidden="true" />
                <span>全部 {total !== undefined ? `(${total})` : ""}</span>
              </ToggleGroupItem>
              {filterTags.map(tag => (
                <ToggleGroupItem key={tag.id} value={tag.id} className={tagFilterClassName}>
                  <Tag aria-hidden="true" />
                  <span className="min-w-0">{tag.name} ({tag.count})</span>
                </ToggleGroupItem>
              ))}
            </ToggleGroup>
            {tags.isError || countsError ? <Button variant="ghost" size="sm" onClick={refresh}>重试加载标签</Button> : null}
            {canEdit && !filter.deleted ? <Button className="quick-notes-manage-tags" size="icon" aria-label="管理标签" title="管理标签" onClick={() => setTagManager(true)} variant="ghost"><Tags size={16} /></Button> : null}
          </div>

          <div
            className="quick-notes-scroll min-w-0 @ob-notes/document-area:-m-2 @ob-notes/document-area:min-h-0 @ob-notes/document-area:flex-1 @ob-notes/document-area:overflow-y-auto @ob-notes/document-area:overscroll-contain @ob-notes/document-area:p-2"
            key={JSON.stringify([filter.deleted, filter.tag, filter.q, filter.sort])}
          >
            {notes.isPending ? <LoadingState label="正在加载随手记…" variant="cards" /> : null}
            {!notes.isPending && !notes.isError && !items.length ? <Empty appearance="plain" className="quick-notes-empty min-h-[340px]" icon={<StickyNote className="size-14 rounded-2xl bg-sidebar-accent p-3 text-sidebar-accent-foreground" aria-hidden="true" />} title={filter.q || filter.tag ? "没有找到匹配的记录" : filter.deleted ? "回收站是空的" : "记下第一个想法"} description={filter.q || filter.tag ? "试试其他关键词或标签。" : filter.deleted ? "移入回收站的记录可以在这里恢复。" : "一句灵感、一段代码、一张图片，都可以从这里开始。"} /> : null}
            <FileContentContext.Provider value={files}><div className={cn("quick-notes-records grid items-start gap-4", view === "cards" && "grid-cols-[repeat(auto-fit,minmax(min(100%,260px),1fr))] @max-ob-notes/document-area:grid-cols-2 [@media(max-width:650px)]:grid-cols-1")}>{items.map(note => <NoteCard key={note.id} note={note} tags={tagItems} canEdit={canEdit} disabled={Boolean(patch)} onEdit={() => setEditing(note)} onPatch={change => void runPatch({ id: note.id, body: { ...change, operation_id: newUUID(), expected_version: note.version } })} />)}</div></FileContentContext.Provider>
            {notes.hasNextPage ? <Button className="quick-notes-load-more mx-auto mt-6 flex" onClick={() => void notes.fetchNextPage()} variant="outline" disabled={notes.isFetchingNextPage} focusableWhenDisabled={(notes.isFetchingNextPage)} aria-busy={notes.isFetchingNextPage || undefined}>{notes.isFetchingNextPage ? <Spinner aria-hidden="true" /> : null}加载更多</Button> : null}
          </div>
        </section>
      </div>
    </div>
    <QuickNoteTags open={tagManager} onOpenChange={setTagManager} tags={tagItems} onChanged={refresh} />
    <Dialog open={Boolean(editing)} onOpenChange={open => { if (!open) setEditing(null); }}><DialogContent className="quick-note-edit-dialog w-[min(720px,calc(100vw-32px))]"><DialogHeader><DialogTitle>{"编辑随手记"}</DialogTitle></DialogHeader>{editing ? <QuickNoteComposer appearance="dialog" key={editing.id} userId={user.id} workspaceId={workspace.id} note={editing} tags={tagItems} canEdit={canEdit} onManageTags={() => setTagManager(true)} onSaved={() => { setEditing(null); refresh(); }} /> : null}</DialogContent></Dialog>
  </DocumentShell>;
}

export function QuickNotesPage() {
  const scope = useStore(authStore, getAuthSessionKey);
  return <QuickNotesWorkspace key={scope} />;
}
