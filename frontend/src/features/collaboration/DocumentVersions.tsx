import { RevisionHistory } from "./RevisionHistory";
import {
  collaborationHintClassName,
  collaborationFormClassName,
  collaborationActionsClassName,
  collaborationEmptyClassName,
  collaborationRevisionClassName,
  collaborationPreviewClassName,
  collaborationRestoreClassName,
  collaborationLabelClassName,
  collaborationTextareaClassName,
  collaborationRevisionMetaClassName,
  collaborationPreviewTitleClassName,
} from "./collaboration-styles";
import { reportError } from "../../shared/api/request-feedback";
import { useRef, useState, type FormEvent } from "react";
import { Textarea as TextArea } from "@orbis/ui/textarea";
import { ApiError } from "../../shared/api/api-client";
import { Button } from "@orbis/ui/button";

import { Input } from "@orbis/ui/input";
import { Combobox } from "@orbis/ui/combobox";
import { LoadingState } from "../../shared/ui/LoadingState";
import { documentVersionLabel, type DocumentVersion, type SaveVersionInput } from "./version-api";
import { useDocumentVersion, useDocumentVersionComparison, useDocumentVersions, useEditDocumentVersion, useRestoreDocumentVersion, useSaveDocumentVersion } from "./version-queries";
import { RevisionContent } from "./RevisionContent";
import type { RestoreSavedRevision } from "./DocumentCollaborationPanel";

const formatTime = new Intl.DateTimeFormat("zh-CN", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Shanghai" });

const uncertain = (error: unknown) => error instanceof ApiError && error.code === "DOCUMENT_WRITE_RESULT_UNKNOWN";

type Props = {
  noteId: string;
  canManage: boolean;
  onPrepare?: () => Promise<number>;
  onRestore: (restore: RestoreSavedRevision) => Promise<void>;
  onBusyChange: (value: boolean) => void;
  onLegacy: () => void;
};

function VersionMetadata({ version, noteId, onBusyChange }: { version: DocumentVersion; noteId: string; onBusyChange: Props["onBusyChange"] }) {
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState(version.name ?? "");
  const [description, setDescription] = useState(version.description);
  const [baseVersion, setBaseVersion] = useState(version.metadata_version);
  const update = useEditDocumentVersion(noteId);
  async function submit(event: FormEvent) {
    event.preventDefault();
    onBusyChange(true);
    try {
      await update.mutateAsync({ id: version.id, name: name.trim() || null, description, expected_metadata_version: baseVersion });
      setEditing(false);

    } catch { /* The mutation exposes the actionable error without discarding input. */ }
    finally { onBusyChange(false); }
  }
  if (!editing) return <Button type="button" variant="secondary" onClick={() => { setName(version.name ?? ""); setDescription(version.description); setBaseVersion(version.metadata_version); setEditing(true); }}>编辑名称与说明</Button>;
  return <form className={collaborationFormClassName} onSubmit={submit}>
    <label className="grid gap-2 text-sm font-medium"><span>{"版本名称"}</span><Input value={name} maxLength={120} disabled={update.isPending || uncertain(update.error)} onChange={event => setName(event.target.value)} /></label>
    <label className={collaborationLabelClassName}><span>版本说明</span><TextArea className={collaborationTextareaClassName} value={description} maxLength={2000} disabled={update.isPending || uncertain(update.error)} onChange={event => setDescription(event.target.value)} /></label>

    <div className={collaborationActionsClassName}><Button type="submit" variant="default" disabled={update.isPending}>{update.isPending ? "正在更新…" : uncertain(update.error) ? "重试更新信息" : "更新版本信息"}</Button><Button type="button" variant="secondary" disabled={update.isPending || uncertain(update.error)} onClick={() => setEditing(false)}>取消</Button></div>
  </form>;
}

function VersionComparison({ noteId, from, to }: { noteId: string; from: string; to: string }) {
  const comparison = useDocumentVersionComparison(noteId, from, to);
  const result = comparison.data?.pages[0];
  const labels = { added: "新增", removed: "删除", modified: "修改", moved: "移动" };
  return <section className="grid min-w-0 gap-4" aria-label="版本差异">
    <h4 className="m-0 text-sm">内容差异</h4>
    {comparison.isPending ? <LoadingState label="正在比较版本…" compact /> : null}

    {comparison.isError ? <Button type="button" variant="secondary" onClick={() => void comparison.refetch()}>重试比较版本</Button> : null}
    {result && result.from.title !== result.to.title ? <p>标题：<del>{result.from.title}</del> → <ins>{result.to.title}</ins></p> : null}
    {result && result.items.length === 0 ? <p className={collaborationHintClassName}>正文内容与结构相同。</p> : null}
    {comparison.data?.pages.flatMap(page => page.items).map(item => <article className="grid min-w-0 gap-3 rounded-lg border border-border p-4 [&_p]:mt-1 [&_p]:mb-0 [&_p]:whitespace-pre-wrap [&_p]:wrap-anywhere [&_p]:text-sm" key={item.block_id}>
      <strong>{labels[item.change]}{item.change === "modified" && item.position_changed ? "并移动" : ""}</strong>
      {item.content_changed ? <><div><span className="text-xs text-(--muted-foreground)">之前</span><p>{item.before_text || "（无文本内容）"}</p></div><div><span className="text-xs text-(--muted-foreground)">之后</span><p>{item.after_text || "（无文本内容）"}</p></div></> : <p className={collaborationHintClassName}>块的位置或层级发生变化。</p>}
    </article>)}
    {comparison.hasNextPage ? <Button type="button" variant="secondary" disabled={comparison.isFetchingNextPage} onClick={() => void comparison.fetchNextPage()}>加载更多差异</Button> : null}
    {result ? <p className={collaborationHintClassName}>文本显示摘要；完整内容可在版本预览中查看。共享表格和外部链接的内容由来源管理。</p> : null}
  </section>;
}

export function DocumentVersions({ noteId, canManage, onPrepare, onRestore, onBusyChange, onLegacy }: Props) {
  const list = useDocumentVersions(noteId);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [compareFrom, setCompareFrom] = useState("");
  const [showRecords, setShowRecords] = useState(false);
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [creating, setCreating] = useState(false);
  const [preparing, setPreparing] = useState(false);
  const [metadataBusy, setMetadataBusy] = useState(false);

  const pendingSave = useRef<SaveVersionInput | null>(null);
  const pendingRestore = useRef<{ id: string; expected_revision: number } | null>(null);
  const save = useSaveDocumentVersion(noteId);
  const restore = useRestoreDocumentVersion(noteId);
  const detail = useDocumentVersion(noteId, selectedId);
  const versions = list.data?.pages.flatMap(page => page.items) ?? [];
  const busy = preparing || save.isPending || restore.isPending || metadataBusy;
  const saveUncertain = uncertain(save.error);
  const restoreUncertain = uncertain(restore.error);

  async function saveVersion(event: FormEvent) {
    event.preventDefault();
    if (!onPrepare || busy) return;
    setPreparing(true); onBusyChange(true);
    try {
      pendingSave.current ??= { name: name.trim(), description, source_revision: await onPrepare() };
      const version = await save.mutateAsync(pendingSave.current);
      pendingSave.current = null; setName(""); setDescription(""); setSelectedId(version.id); setCreating(false);

    } catch (cause) {
      if (!uncertain(cause)) pendingSave.current = null;
      reportError(cause);
    } finally { setPreparing(false); onBusyChange(false); }
  }
  async function restoreSelected() {
    if (!selectedId || busy) return;
    onBusyChange(true);
    try {
      await onRestore(expected => {
        pendingRestore.current ??= { id: selectedId, expected_revision: expected };
        return restore.mutateAsync(pendingRestore.current);
      });
      pendingRestore.current = null;

    } catch (cause) {   if (!uncertain(cause)) pendingRestore.current = null; reportError(cause); }
    finally { onBusyChange(false); }
  }

  const selectedVersion = detail.data?.version;
  const comparisonVersion = versions.find(item => item.id === compareFrom);
  const reverseHistory = selectedVersion && comparisonVersion && comparisonVersion.source_revision > selectedVersion.source_revision;
  const historyEnd = reverseHistory ? compareFrom : selectedId;
  const historyStart = reverseHistory ? selectedId : compareFrom;
  const comparisonItems = [{ value: "", label: "选择另一个版本" }, ...versions.filter(version => version.id !== selectedId).map(version => ({ value: version.id, label: `${documentVersionLabel(version)} · ${formatTime.format(version.captured_at_ms)}` }))];
  return <section aria-label="文档版本管理" className="grid gap-5 max-[600px]:[&_[data-slot=button]]:min-h-(--ob-control-height-touch) max-[600px]:[&_[data-slot=input]]:min-h-(--ob-control-height-touch) max-[600px]:[&_[data-slot=select-trigger]]:min-h-(--ob-control-height-touch)">
    <p className={collaborationHintClassName}>命名版本指向已提交的修订，可以查看两次命名之间的修改记录。</p>
    {list.isSuccess && !list.data.pages[0].automatic_history_enabled ? <p className={collaborationHintClassName}>自动历史未启用，可以手动保存命名版本。</p> : null}
    {!canManage ? <p className={collaborationHintClassName}>只读成员可以查看历史，保存和恢复版本需要编辑权限。</p> : null}
    {canManage && onPrepare && !creating ? <Button type="button" variant="default" disabled={busy || restoreUncertain} onClick={() => setCreating(true)}>新建命名版本</Button> : null}
    {canManage && onPrepare && creating ? <form className="grid gap-2.5 border-b border-border pb-5" onSubmit={saveVersion}>
      <label className="grid gap-2 text-sm font-medium"><span>{"新版本名称"}</span><Input placeholder="例如：评审稿" value={name} maxLength={120} required disabled={busy || saveUncertain || restoreUncertain} onChange={event => setName(event.target.value)} /></label>
      <label className={collaborationLabelClassName}><span>版本说明（可选）</span><TextArea className={collaborationTextareaClassName} value={description} maxLength={2000} disabled={busy || saveUncertain} onChange={event => setDescription(event.target.value)} /></label>
      <Button type="submit" variant="default" disabled={busy || restoreUncertain || !name.trim()}>{busy ? "正在保存版本…" : saveUncertain ? "重试保存版本" : "保存命名版本"}</Button>
      <Button type="button" variant="secondary" disabled={busy || saveUncertain} onClick={() => setCreating(false)}>取消新建版本</Button>
    </form> : null}

    {list.isPending ? <LoadingState label="正在加载版本…" compact /> : null}

    {list.isError ? <Button type="button" variant="secondary" onClick={() => void list.refetch()}>重试加载版本</Button> : null}
    {list.isSuccess && versions.length === 0 ? <p className={collaborationEmptyClassName}>暂无命名版本。提交更改后，可以为这次修订命名。</p> : null}
    <div className="grid gap-1.25">{versions.map(version => <Button type="button" className={collaborationRevisionClassName} key={version.id} aria-label={`查看版本 ${documentVersionLabel(version)}`} aria-pressed={selectedId === version.id} disabled={busy || saveUncertain || restoreUncertain} onClick={() => { setSelectedId(version.id); setCompareFrom(""); setShowRecords(false);  }} variant={selectedId === version.id ? "secondary" : "outline"}>
      <span>{documentVersionLabel(version)}</span><small className={collaborationRevisionMetaClassName}>{version.author_name || "历史作者"} · {formatTime.format(version.captured_at_ms)}</small>
      {version.description ? <small className={collaborationRevisionMetaClassName}>{version.description}</small> : null}
    </Button>)}</div>
    {list.hasNextPage ? <Button type="button" variant="secondary" disabled={busy || list.isFetchingNextPage} onClick={() => void list.fetchNextPage()}>加载更多版本</Button> : null}
    {selectedId ? <div className={`${collaborationPreviewClassName} [&>form]:my-4 [&>label]:my-4`}>
      {detail.isPending ? <LoadingState label="正在加载版本正文…" compact /> : null}

      {detail.isError ? <Button type="button" variant="secondary" onClick={() => void detail.refetch()}>重试加载正文</Button> : null}
      {detail.data ? <>
        <h3 className={collaborationPreviewTitleClassName}>{documentVersionLabel(detail.data.version)}</h3>
        <p className={collaborationHintClassName}>内容保存于 {formatTime.format(detail.data.version.captured_at_ms)}</p>
        {detail.data.dependencies.some(dep => dep.kind === "sheet_link") ? <p className={collaborationHintClassName}>此文档包含共享表格链接。预览显示来源当前可见的数据；恢复只恢复链接，表格数据由来源独立管理。</p> : null}
        {canManage && !saveUncertain && !restoreUncertain ? <VersionMetadata key={selectedId} noteId={noteId} version={detail.data.version} onBusyChange={value => { setMetadataBusy(value); onBusyChange(value); }} /> : null}
        <RevisionContent noteId={noteId} version={detail.data.version.source_revision} blocks={detail.data.blocks} />
        {versions.some(version => version.id !== selectedId) ? <label className="grid gap-2 text-sm font-medium"><span>{"选择比较起点"}</span><Combobox
          value={compareFrom}
          disabled={busy}
          onValueChange={value => { if (value !== null) setCompareFrom(value); }}
          items={comparisonItems} label="选择比较起点" /></label> : null}
        <Button variant="secondary" aria-expanded={showRecords} onClick={() => setShowRecords(!showRecords)}>{showRecords ? "收起修改记录" : "查看修改记录"}</Button>
        {showRecords ? <RevisionHistory key={`${selectedId}:${compareFrom}`} noteId={noteId} versionId={historyEnd!} fromId={historyStart || undefined} /> : null}
        {compareFrom ? <VersionComparison noteId={noteId} from={compareFrom} to={selectedId} /> : null}
        {canManage ? <div className={collaborationRestoreClassName}><p className={collaborationHintClassName}>恢复后会生成新修订。请先提交需要保留的草稿。</p><Button type="button" variant="default" disabled={busy} onClick={restoreSelected}>{restore.isPending ? "正在恢复…" : "恢复此版本"}</Button></div> : null}
      </> : null}
    </div> : null}
    <Button type="button" variant="secondary" disabled={busy || saveUncertain || restoreUncertain} onClick={onLegacy}>查看全部保存记录</Button>
  </section>;
}
