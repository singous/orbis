import { Spinner } from "@orbis/ui/spinner";
import {
  collaborationHintClassName,
  collaborationEmptyClassName,
  collaborationRevisionClassName,
  collaborationPreviewClassName,
  collaborationRestoreClassName,
  collaborationRevisionMetaClassName,
  collaborationPreviewTitleClassName,
} from "./collaboration-styles";

import { Button } from "@orbis/ui/button";
import { reportError } from "../../shared/api/request-feedback";
import { LoadingState } from "../../shared/ui/LoadingState";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@orbis/ui/tabs";

import { Sheet, SheetContent, SheetTitle } from "@orbis/ui/sheet";
import { History, MessageSquare, X } from "../../shared/ui/icons";
import { useRef, useState, type RefObject } from "react";
import type { NoteContent } from "../../shared/api/schemas";
import { RevisionContent } from "./RevisionContent";
import { useRevision, useRevisions, useRestoreRevision } from "./queries";
import { DocumentVersions } from "./DocumentVersions";
import { DocumentComments, type DocumentCommentsProps } from "./DocumentComments";
export { DocumentComments };

export type RestoreSavedRevision = (expectedVersion: number) => Promise<NoteContent>;
type Props = DocumentCommentsProps & {
  finalFocus?: RefObject<HTMLElement | null>;
  open?: boolean;
  onClose: () => void;
  onRestore: (restore: RestoreSavedRevision) => Promise<void>;
  onPrepareVersion?: () => Promise<number>;
};
const timestamp = new Intl.DateTimeFormat("zh-CN", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Shanghai" });

function Revisions({ noteId, canManage, onRestore, onBusyChange }: Pick<Props, "noteId" | "canManage" | "onRestore"> & { onBusyChange: (busy: boolean) => void }) {
  const query = useRevisions(noteId);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const detail = useRevision(noteId, selectedId);
  const restore = useRestoreRevision(noteId);
  const [pending, setPending] = useState(false);

  async function restoreSelected() {
    if (!selectedId || pending || !canManage) return;
    setPending(true); onBusyChange(true);
    try {
      await onRestore((expectedVersion) => restore.mutateAsync({ revisionId: selectedId, expectedVersion }));

    } catch (cause) { reportError(cause);
    }
    finally { setPending(false); onBusyChange(false); }
  }
  return <section aria-label="文档历史版本" className="grid gap-5">
    <p className={collaborationHintClassName}>这里保留了逐次保存记录，可用于查找较早的内容。</p>
    {!canManage ? <p className={collaborationHintClassName}>只读成员可以查看历史，恢复需要编辑权限。</p> : null}
    {query.isPending ? <LoadingState label="正在加载历史…" compact /> : null}

    {query.isError ? <Button variant="secondary" type="button" onClick={() => void query.refetch()}>重试加载历史</Button> : null}
    {query.data?.pages[0].items.length === 0 ? <p className={collaborationEmptyClassName}>暂无历史版本，首次保存正文后会在这里显示。</p> : null}
    <div className="grid gap-1.25">{query.data?.pages.flatMap((page) => page.items).map((revision) => <Button type="button" className={collaborationRevisionClassName} key={revision.id} aria-label={`查看保存记录 ${revision.content_version}`} aria-pressed={selectedId === revision.id} disabled={pending} onClick={() => { setSelectedId(revision.id);  }} variant={selectedId === revision.id ? "secondary" : "outline"}><span>{timestamp.format(revision.created_at_ms)}</span><small className={collaborationRevisionMetaClassName}>{revision.author_name} · {timestamp.format(revision.created_at_ms)}</small></Button>)}</div>
    {query.hasNextPage ? <Button variant="secondary" type="button"  disabled={query.isFetchingNextPage || (query.isFetchingNextPage || pending)} onClick={() => void query.fetchNextPage()} aria-busy={query.isFetchingNextPage || undefined}>{query.isFetchingNextPage ? <Spinner aria-hidden="true" /> : null}{query.isFetchingNextPage ? "正在加载…" : "加载更多版本"}</Button> : null}
    {selectedId ? <div className={collaborationPreviewClassName}>
      {detail.isPending ? <LoadingState label="正在加载版本正文…" variant="editor" /> : null}

      {detail.isError ? <Button variant="secondary" type="button" onClick={() => void detail.refetch()}>重试加载正文</Button> : null}
      {detail.data ? <><h3 className={collaborationPreviewTitleClassName}>保存记录预览</h3><RevisionContent noteId={noteId} version={detail.data.content_version} blocks={detail.data.blocks}/>{canManage ? <div className={collaborationRestoreClassName}><p className={collaborationHintClassName}>请先提交当前草稿。恢复会将此正文保存为新版本。标题也会恢复至该版本；未记录标题的旧版本保留当前标题。</p><Button variant="default" type="button" onClick={restoreSelected} disabled={pending}>{pending ? "正在保存草稿并恢复…" : "恢复此版本"}</Button></div> : null}</> : null}

    </div> : null}
  </section>;
}

export function DocumentCollaborationPanel(props: Props) {
  const initialFocus = useRef<HTMLElement | null>(null);
  const [busy, setBusy] = useState(false);
  const [legacy, setLegacy] = useState(false);
  const [tab, setTab] = useState<"comments" | "revisions">("comments");
  return <Sheet open={props.open ?? true}   onOpenChange={(open, details) => { if (!open && busy) { details.cancel(); return; } if (!open) props.onClose(); }} disablePointerDismissal={busy}>
    <SheetContent initialFocus={props.target ? initialFocus : undefined} finalFocus={props.finalFocus} showCloseButton={false} className="collaboration-panel flex flex-col gap-0 p-0" aria-describedby="collaboration-description">
      <header className="flex items-start justify-between gap-5 border-b border-border px-6 pt-6.5 pb-5 max-[600px]:px-4.5 max-[600px]:pt-[max(20px,env(safe-area-inset-top))] max-[600px]:pb-4.5"><div><SheetTitle className="mt-0 mb-1.5 text-base leading-6 font-semibold">评论与历史</SheetTitle><p id="collaboration-description" className="m-0 text-xs text-(--muted-foreground)">讨论文档，查看和恢复已保存的正文。</p></div><Button  type="button" aria-label="关闭评论与历史" disabled={busy} onClick={props.onClose} variant="ghost" size="icon"><X size={18} aria-hidden="true" /></Button></header>
      <Tabs className="flex min-h-0 flex-1 flex-col gap-0" value={tab} onValueChange={(key) => { if (key === "comments" || key === "revisions") setTab(key); }}>
        <div className="flex gap-2 border-b border-border px-6 py-3.5 max-[600px]:px-4.5 max-[600px]:py-3"><TabsList activateOnFocus aria-label="协作面板内容">
          <TabsTrigger className="min-w-max whitespace-nowrap max-[600px]:min-h-(--ob-control-height-touch)" value="comments" disabled={busy}><MessageSquare size={16} aria-hidden="true" />评论</TabsTrigger>
          <TabsTrigger className="min-w-max whitespace-nowrap max-[600px]:min-h-(--ob-control-height-touch)" value="revisions" disabled={busy}><History size={16} aria-hidden="true" />历史版本</TabsTrigger>
        </TabsList></div>
        <div className="m-0 min-h-0 flex-1 overflow-y-auto overscroll-contain px-6 pt-5.5 pb-[max(24px,env(safe-area-inset-bottom))] max-[600px]:px-4.5 max-[600px]:pt-4.5"><TabsContent value="comments" keepMounted><div hidden={tab !== "comments"}><DocumentComments {...props} focusTarget={initialFocus} /></div></TabsContent><TabsContent value="revisions">{tab === "revisions" ? legacy ? <><Button type="button" variant="secondary" disabled={busy} onClick={() => setLegacy(false)}>返回版本时间线</Button><Revisions {...props} onBusyChange={setBusy} /></> : <DocumentVersions {...props} onPrepare={props.onPrepareVersion} onBusyChange={setBusy} onLegacy={() => setLegacy(true)} /> : null}</TabsContent></div>
      </Tabs>
    </SheetContent>
  </Sheet>;
}
