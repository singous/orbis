import { ResourceDialog } from "../documents/ResourceDialog";
import { cn } from "@orbis/ui/cn";
import { sheetActionClassName, sheetWorkspaceClassName } from "./sheet-chrome";
import { documentCommentTriggerClassName } from "../documents/editor/document-chrome";
import { releaseFeatures } from "../../shared/release-features";
import { reportError } from "../../shared/api/request-feedback";
import { showToast } from "../../shared/ui/Toast";
import { ConfirmAction } from "../../shared/ui/ConfirmAction";
import { DraftActions } from "../../shared/ui/DraftActions";
import { Button } from "@orbis/ui/button";

import { DropdownMenu, DropdownMenuContent, DropdownMenuGroup, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from "@orbis/ui/dropdown-menu";
import { useIsFetching, useQuery } from "@tanstack/react-query";
import {
  Archive,
  BookOpen,
  Copy,
  Link2,
  MessageSquare,
  MoreHorizontal,
  Pencil,
  X,
} from "@orbis/ui/icons";
import { lazy, Suspense, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import {
  useNavigate,
  useSearchParams,
} from "react-router-dom";
import { useStore } from "zustand";
import { authStore } from "../../shared/auth/auth-store";
import { newUUID } from "../../shared/ids";
import { preparePendingNavigation } from "../../shared/navigation/pending-navigation";

import { EmbeddedSurface } from "../../shared/ui/EmbeddedSurface";
import { DocumentSaveStatus, type DocumentStatusState } from "../documents/editor/DocumentSaveStatus";
import { SheetLoading } from "./SheetLoading";
import { groupBy } from "./grouping";
import { SheetSummary } from "./SheetSummary";
import { SheetViewPanels } from "./SheetViewPanels";
import { SheetViewTabs } from "./SheetViewTabs";
import { formatNotebookUpdateTime } from "../documents/notebook-update-time";
import { SheetRecordToolbar } from "./SheetRecordToolbar";
import type { Note } from "../../shared/api/schemas";
import { createNotebookSidebar } from "../documents/NotebookSectionMenu";
import { getNotebook } from "../documents/api";
import { useArchiveNote, useNotebook } from "../documents/queries";
import { listMemberChoices } from "../members/api";
import { ShareButton } from "../sharing/ShareButton";
import { WorkspaceShell } from "../workspace/WorkspaceShell";
import { canMutateWorkspaceContent } from "../workspace/capabilities";
import { SheetRecordDrawer, type RecordTarget } from "./SheetRecordDrawer";
import { FieldSettings } from "./FieldSettings";
import { anchorAt, type Anchor } from "./Popover";
import { SheetBoard } from "./SheetBoard";
import { SheetForms } from "./SheetForms";
import { SheetGrid } from "./SheetGrid";
import { ViewSettings, type SettingsMode } from "./ViewSettings";
import {
  KINDS,
  newField,
  newView,
  type Field,
  type Form,
  type View,
} from "./model";
import { SheetWorkspaceMenu, type SheetMenu } from "./SheetWorkspaceMenu";
import { removeFieldDefinition, updateFieldDefinition } from "./definition";
import { sheetBoardQueryKey, useSheet } from "./use-sheet";

const DocumentComments = lazy(() =>
  import("../collaboration/DocumentCollaborationPanel").then((m) => ({
    default: m.DocumentComments,
  })),
);

// 分组请求各自完成时只更新状态图标，避免触发整个工作区和每张卡片重绘。
function SheetSaveStatus({ state, label, boardKey }: {
  state: DocumentStatusState;
  label?: string;
  boardKey?: ReturnType<typeof sheetBoardQueryKey>;
}) {
  const loading = useIsFetching({
    queryKey: boardKey,
    predicate: query => !!boardKey && query.state.data === undefined,
  }) > 0;
  const showLoading = loading && (state === "saved" || state === "readonly");
  return <DocumentSaveStatus compact state={showLoading ? "loading" : state}
    label={label} className="[&.is-saved]:bg-transparent" />;
}

export function SheetWorkspace({
  id,
  embedded = false,
  initialView = "",
  readOnly = false,
  onViewChange,
  embedKey,
  documentNote,
}: {
  id: string;
  documentNote?: Pick<Note, "id" | "title" | "notebook_id">;
  embedded?: boolean;
  embedKey?: string;
  initialView?: string;
  readOnly?: boolean;
  onViewChange?: (id: string) => void;
}) {
  const [params, setParams] = useSearchParams(),
    [localView, setLocalView] = useState(initialView),
    [search, setSearch] = useState(""),
    [query, setQuery] = useState("");
  const selectedView = embedded ? localView : (params.get("view") ?? "");
  const [record, setRecord] = useState<RecordTarget | null>(null);
  const c = useSheet(id, selectedView, query);
  useEffect(() => setRecord(null), [id, selectedView]);
  const pendingSwitch = useRef<{ target: string; controller: AbortController } | null>(null);
  useLayoutEffect(() => {
    if (pendingSwitch.current?.target === selectedView) pendingSwitch.current = null;
  }, [selectedView]);
  useEffect(() => () => {
    pendingSwitch.current?.controller.abort();
    pendingSwitch.current = null;
  }, [id]);
  const workspace = useStore(authStore, state => state.workspace);
  const canEdit = !readOnly && canMutateWorkspaceContent(workspace);
  const [menu, setMenu] = useState<SheetMenu | null>(null),
    [fieldEdit, setFieldEdit] = useState<{
      field: Field;
      index?: number;
      relative?: { fieldID: string; after: boolean };
      anchor?: Anchor;
    } | null>(null),
    [settings, setSettings] = useState<{
      mode: SettingsMode;
      anchor: Anchor;
      fieldID?: string;
    } | null>(null);
  const [rename, setRename] = useState<View | null>(null),
    [titleEdit, setTitleEdit] = useState(false);
  const members = useQuery({
    queryKey: ["sheet-members", c.auth.workspaceId],
    queryFn: ({ signal }) => listMemberChoices(c.auth, signal),
    staleTime: 60000,
  });
  const people = (members.data?.items ?? []).map((m) => ({
    id: m.user_id,
    label: m.display_name || m.email,
    email: m.email,
    avatar_asset_id: m.avatar_asset_id,
    color: "gray",
  }));
  useEffect(() => {
    const timer = setTimeout(() => setQuery(search), 250);
    return () => clearTimeout(timer);
  }, [search]);
  const [commentsOpen, setCommentsOpen] = useState(false);
  const [cellDirty, setCellDirty] = useState(false);
  const navigate = useNavigate(),
    archiveNote = useArchiveNote();
  const notebook = useNotebook(c.meta.data?.collection_id ?? documentNote?.notebook_id);
  const userID = useStore(authStore, (s) => s.user?.id ?? "");
  const sheet = c.meta.data,
    view = c.view;
  const fields = useMemo(
    () =>
      sheet?.definition.fields.map((f) =>
        ["person", "created_by", "updated_by"].includes(f.kind)
          ? { ...f, options: people }
          : f,
      ) ?? [],
    [sheet, members.data],
  );
  if (!sheet || !view) return (
    <SheetLoading canEdit={canEdit} embedded={embedded}
      title={sheet?.title ?? documentNote?.title}
      notebookId={sheet?.collection_id ?? documentNote?.notebook_id}
      documentId={sheet?.document_id ?? documentNote?.id}
      onRetry={(c.meta.isError || sheet) ? () => void c.meta.refetch() : undefined}
    />
  );
  const activeForm = releaseFeatures.sheetForms ? c.forms.data?.find((f) => f.id === selectedView) : undefined;
  const fail = (error: unknown) => {
    reportError(error);
    c.setError(error instanceof Error ? error.message : String(error));
  };
  function choose(id: string) {
    // activateOnFocus 的聚焦和点击可能先于路由提交，合并同一目标的两次通知。
    if (pendingSwitch.current?.target === id) return;
    pendingSwitch.current?.controller.abort();
    pendingSwitch.current = null;
    if ((selectedView || view?.id) === id) return;
    const controller = new AbortController();
    pendingSwitch.current = { target: id, controller };
    void preparePendingNavigation(controller.signal)
      .then(() => {
        if (controller.signal.aborted) return;
        if (embedded) {
          setLocalView(id);
          if (sheet!.definition.views.some((view) => view.id === id))
            onViewChange?.(id);
        } else setParams({ view: id });
        setMenu(null);
      })
      .catch(error => {
        if (controller.signal.aborted) return;
        pendingSwitch.current = null;
        if (!(error instanceof DOMException && error.name === "AbortError")) fail(error);
      });
  }
  async function saveView(next: View) {
    await preparePendingNavigation();
    return c.update({
      ...sheet!,
      definition: {
        ...sheet!.definition,
        views: sheet!.definition.views.map((v) =>
          v.id === next.id ? next : v,
        ),
      },
    });
  }
  async function saveField(next: Field, insertIndex?: number, relative = fieldEdit?.relative) {
    return c.update({ ...sheet!, definition: updateFieldDefinition(sheet!.definition, next, insertIndex ?? fieldEdit?.index, relative) });
  }

  async function addView(kind: "grid" | "kanban" | "form") {
    if (kind === "form" && !releaseFeatures.sheetForms) return;
    try {
      await preparePendingNavigation();
    } catch (error) {
      fail(error);
      return;
    }
    setMenu(null);
    if (kind === "form") {
      const form: Form = {
        id: newUUID(),
        sheet_id: id,
        version: 0,
        enabled: false,
        config: {
          title: "表单",
          description: "",
          fields: sheet!.definition.fields
            .filter((f) => !KINDS[f.kind].system)
            .map((f) => ({ field_id: f.id, required: true, description: "" })),
        },
      };
      try {
        await c.api.saveForm(id, form);
        await c.forms.refetch();
        choose(form.id);
      } catch (e) {
        fail(e);
      }
      return;
    }
    const next = newView(sheet!, kind);
    try {
      await c.update({
        ...sheet!,
        definition: {
          ...sheet!.definition,
          views: [...sheet!.definition.views, next],
        },
      });
      choose(next.id);
    } catch (e) {
      fail(e);
    }
  }
  function addRecord() {
    void c.change([{ id: newUUID(), version: 0, values: {} }]).catch(fail);
  }
  function fieldAction(action: string, field: Field, anchor: Anchor) {
    setMenu(null);
    const index = sheet!.definition.fields.findIndex((f) => f.id === field.id);
    if (action === "color") setMenu({ kind: "color", field, anchor });
    if (action === "duplicates")
      void saveView({
        ...view!,
        highlight_duplicates: view!.highlight_duplicates.includes(field.id)
          ? view!.highlight_duplicates.filter((id) => id !== field.id)
          : [...view!.highlight_duplicates, field.id],
      }).catch(fail);
    if (action === "edit") setFieldEdit({ field, anchor });
    if (action === "left" || action === "right")
      setFieldEdit({
        field: newField(),
        anchor,
        index: index + (action === "right" ? 1 : 0),
        relative: { fieldID: field.id, after: action === "right" },
      });
    if (action === "copy") {
      const next = {
        ...structuredClone(field),
        id: newUUID(),
        name: `${field.name} 副本`,
        copy_from: field.id,
      };
      void saveField(next, index + 1, { fieldID: field.id, after: true }).catch(fail);
    }
    if (action === "hide")
      void saveView({
        ...view!,
        field_ids: view!.field_ids.filter((id) => id !== field.id),
      }).catch(fail);
    if (action === "delete") {
      void c.update({ ...sheet!, definition: removeFieldDefinition(sheet!.definition, field.id) }).catch(fail);
    }

    if (action === "asc" || action === "desc")
      void saveView({
        ...view!,
        sorts: [{ field_id: field.id, descending: action === "desc" }],
      }).catch(fail);
    if (action === "group")
      void saveView(groupBy(view!, field.id)).catch(fail);
    if (action === "filter") setSettings({ mode: "filter", anchor, fieldID: field.id });
  }
  // 仅未能确认的草稿需要恢复入口。正常写入过程中只显示固定宽度的保存图标。
  const draftActions = c.hasPending && !c.busy ? <DraftActions><section><h3 className="mb-2 text-sm font-semibold">当前修改</h3>
            <div className="mt-3 flex flex-wrap gap-2">
              <Button
                size="sm"
                disabled={c.busy || !canEdit}
                onClick={() => void c.change().catch(fail)}
              >
                重试保存
              </Button>
              <Button
                size="sm"
                onClick={() => {
                  const blob = new Blob([c.exportDraft()], {
                    type: "application/json",
                  });
                  const url = URL.createObjectURL(blob),
                    a = document.createElement("a");
                  a.href = url;
                  a.download = "table-draft.json";
                  a.click();
                  URL.revokeObjectURL(url);
                }}
              >
                导出本机修改
              </Button>
              <ConfirmAction title="放弃本次修改" description="未保存的表格修改将被清除。需要保留时，请先导出本机修改。" confirmLabel="确认放弃" disabled={c.busy} onConfirm={c.discard}>
                <Button size="sm" disabled={c.busy}>放弃本次修改</Button>
              </ConfirmAction>
            </div>
          </section></DraftActions> : null;
  const recordStatus = !activeForm && c.pages.isError ? "读取记录失败" : undefined;
  const saveStatus: DocumentStatusState = c.error ? "error"
    : c.saving ? "saving"
    : c.hasPending || cellDirty ? "dirty"
    : recordStatus ? "error"
    : !activeForm && (c.pages.isLoading || (view.kind === "kanban" && c.stats.isLoading)) ? "loading"
    : canEdit ? "saved"
    : "readonly";
  async function copyLink() {
    try {
      await navigator.clipboard.writeText(location.href);
      showToast({ title: "链接已复制", tone: "success" });
    } catch (error) {
      reportError(error);
    }
  }
  const actions = (
    <div className="sheet-header-actions flex shrink-0 items-center gap-1 text-muted-foreground">{draftActions}
      <SheetSaveStatus state={saveStatus} label={c.error ? undefined : recordStatus}
        boardKey={!activeForm && view.kind === "kanban" ? sheetBoardQueryKey(c.auth.workspaceId, id, view.id) : undefined} />
      {!releaseFeatures.boardAndSheetSharing && (
        <Button variant="ghost" size="icon" className="max-[768px]:hidden" aria-label="复制链接"
          onClick={copyLink} title="复制当前视图链接"><Link2 /></Button>
      )}
      {canEdit && (
        (releaseFeatures.boardAndSheetSharing ? <ShareButton
          notebookId={sheet.collection_id}
          noteId={sheet.document_id}
          title={sheet.title}
        /> : null)
      )}
      {releaseFeatures.boardAndSheetCollaboration && <Button
        className={cn(sheetActionClassName, documentCommentTriggerClassName)}
        size="sm"
        aria-label="评论"
        aria-expanded={commentsOpen}
        onClick={() => setCommentsOpen(!commentsOpen)} variant="ghost"
      >
        <MessageSquare size={16} />
        <span>评论</span>
      </Button>}
      <DropdownMenu>
        <DropdownMenuTrigger render={<Button className={cn(sheetActionClassName)} aria-label="更多文档操作" variant="ghost" size="icon">
          <MoreHorizontal size={18} />
        </Button>} />
        <DropdownMenuContent size="sm" align="end" className="document-actions-popover" aria-label="文档操作">
          <DropdownMenuGroup>
            <DropdownMenuLabel className="grid max-w-64 gap-1">
              <span className="truncate text-sm text-foreground" title={sheet.title}>{sheet.title}</span>
              <time dateTime={new Date(sheet.updated_at_ms).toISOString()}>最近修改 {formatNotebookUpdateTime(sheet.updated_at_ms)}</time>
            </DropdownMenuLabel>
            <DropdownMenuItem label="打开笔记本" icon={<BookOpen />} description={notebook.data?.title}
              onClick={() => navigate(`/collections/${sheet.collection_id}`)}>打开笔记本</DropdownMenuItem>
          </DropdownMenuGroup>
          <DropdownMenuSeparator />
          {canEdit && <DropdownMenuItem label="重命名数据表" icon={<Pencil />} disabled={c.busy || c.hasPending}
            onClick={() => setTitleEdit(true)}>重命名数据表</DropdownMenuItem>}
          <DropdownMenuItem label="复制链接" onClick={copyLink}>
            <Copy size={15} /><span>复制链接</span>
          </DropdownMenuItem>
          {canEdit && <DropdownMenuItem label="归档文档" disabled={c.busy || c.hasPending || archiveNote.isPending} onClick={() => {
            void (async () => {
              await preparePendingNavigation();
              const owner = await getNotebook(sheet.collection_id, c.auth);
              await archiveNote.mutateAsync({ id: sheet.document_id, archived: true, expected_directory_version: owner.directory_version });
              navigate(`/collections/${sheet.collection_id}`);
            })().catch(fail);
          }}>
            <Archive size={15} /><span>归档文档</span>
          </DropdownMenuItem>}
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  );
  const viewTabs = (
    <SheetViewTabs
      views={sheet.definition.views}
      forms={releaseFeatures.sheetForms ? c.forms.data : undefined}
      activeId={activeForm?.id ?? view.id}
      editable={canEdit}
      rename={rename}
      onRename={setRename}
      onSaveName={next => void saveView(next).then(() => setRename(null)).catch(fail)}
      onOrder={c.busy || c.hasPending ? undefined : async views => {
        await preparePendingNavigation();
        // A URL without a view selects the first tab. Pin its current identity
        // before changing the order, without adding a browser history entry.
        if (selectedView !== view.id && !activeForm && views[0].id !== view.id) {
          if (embedded) setLocalView(view.id);
          else {
            const next = new URLSearchParams(params);
            next.set("view", view.id);
            setParams(next, { replace: true });
          }
        }
        return c.update({ ...sheet, definition: { ...sheet.definition, views } });
      }}
      onSelect={choose}
      onIntent={c.prefetchView}
      onMenu={setMenu}
      status={embedded ? (!canEdit ? "只读" : c.error ? "保存失败" : c.saving ? "保存中…" : c.hasPending || cellDirty ? "待保存" : "已保存") : undefined}
    />
  );
  const content = (
    <div
      className={cn(sheetWorkspaceClassName, embedded && "sheet-embedded-workspace h-full")}
    >
      {!embedded && <h1 className="sr-only">{sheet.title}</h1>}
      {embedded && viewTabs}
      {titleEdit && canEdit && <ResourceDialog open title="重命名数据表" label="数据表名称" placeholder="输入数据表名称"
        initialValue={sheet.title} pending={c.busy} submitLabel="保存" onClose={() => setTitleEdit(false)}
        onSubmit={async title => {
          if (title !== sheet.title) await c.update({ ...sheet, title });
          setTitleEdit(false);
        }} />}
      {activeForm ? (
        <SheetForms
          key={activeForm.id}
          controller={c}
          form={activeForm}
          fields={fields}
          readOnly={!canEdit}
        />
      ) : (
        <>
          <SheetRecordToolbar embedded={embedded} canEdit={canEdit} busy={c.busy} view={view} search={search}
            onSettings={(mode, target) => setSettings({ mode, anchor: anchorAt(target) })}
            onSearch={setSearch} activeMode={settings?.mode}
            onRefresh={c.refresh} onNewField={target => setFieldEdit({ field: newField(), anchor: anchorAt(target) })}
            onAdd={addRecord}
            onCreateForm={() => void addView("form")}
          />

          <SheetViewPanels key={c.draftKey} views={sheet.definition.views} activeId={view.id}
            inputs={[
              sheet, view, fields, canEdit, query, fieldEdit, c.auth, c.change, c.busy, c.hasPending,
              c.pages.data, c.stats.data, c.pages.isLoading, c.pages.isFetchingNextPage, c.pages.hasNextPage,
              c.pages.fetchNextPage, c.pages.fetchPreviousPage, c.pages.hasPreviousPage, c.pages.isFetchingPreviousPage,
              c.confirmedRows, c.discardVersion, c.overlay,
            ]}>
            {view.kind === "grid" ? (
              <SheetGrid
                manualOrder={!view.sorts.length && !view.group_field_id && !view.filters.length && !query}
                duplicates={Object.fromEntries(
                  view.highlight_duplicates.map((id) => [
                    id,
                    c.pages.data?.pages.flatMap(
                      (p) => p.duplicate_ids[id] ?? [],
                    ) ?? [],
                  ]),
                )}
                rows={c.rows}
                confirmedRows={c.confirmedRows}
                draftKey={c.draftKey}
                discardVersion={c.discardVersion}
                rowOffset={c.rowOffset}
                total={c.stats.data?.total}
                groupCounts={c.stats.data?.groups}
                searching={Boolean(query)}
                fields={fields}
                view={view}
                readOnly={!canEdit}
                busy={c.busy || c.hasPending}
                hasPending={c.hasPending}
                auth={c.auth}
                onChange={c.change}
                onFieldMenu={(field, anchor) =>
                  setMenu({ kind: "field", field, anchor })
                }
                onNewField={(anchor) =>
                  setFieldEdit({ field: newField(), anchor })
                }
                onWidth={(id, width) => saveView({
                  ...view,
                  widths: { ...view.widths, [id]: width },
                })}
                onCreateOption={async (field, label) => {
                  const existing = field.options.find((o) => o.label === label);
                  if (existing) return existing.id;
                  const option = { id: newUUID(), label, color: "purple" };
                  await saveField({
                    ...field,
                    options: [...field.options, option],
                  });
                  return option.id;
                }}
                onInspect={setRecord}
                onDraftChange={setCellDirty}
                onAdd={addRecord}
                hasMore={c.pages.hasNextPage}
                loading={c.pages.isLoading || c.pages.isFetchingNextPage || c.pages.isFetchingPreviousPage}
                onMore={() => c.pages.fetchNextPage({ cancelRefetch: false })}
                onPrevious={c.pages.hasPreviousPage ? () => c.pages.fetchPreviousPage({ cancelRefetch: false }) : undefined}
                loadRecord={c.loadRecord}
                onError={fail}
                onPasteError={reportError}
              />
            ) : (
              <SheetBoard
                controller={c}
                fields={fields}
                readOnly={!canEdit}
                onRecord={setRecord}
                onOrder={group_order => saveView({ ...view, group_order })}
                onEditGroup={target => {
                  const field = fields.find(candidate => candidate.id === view.group_field_id);
                  if (field) setFieldEdit({ field, anchor: anchorAt(target) });
                }}
              />
            )}
            {view.kind !== "grid" && (
              <SheetSummary view={view} groupField={fields.find(field => field.id === view.group_field_id)}
                total={c.stats.data?.total} groups={c.stats.data?.groups} />
            )}
          </SheetViewPanels>
        </>
      )}
      {menu && <SheetWorkspaceMenu viewKind={view.kind} menu={menu} busy={c.busy} fieldCount={fields.length}
        visibleFieldCount={view.field_ids.length} viewCount={sheet.definition.views.length}
        onClose={() => setMenu(null)} onRename={setRename} onAdd={kind => void addView(kind)}
        onColor={(fieldID, color) => { void saveView({ ...view, text_colors: { ...view.text_colors, [fieldID]: color } }).catch(fail); }}
        onDuplicate={source => {
          const next = { ...structuredClone(source), id: newUUID(), name: `${source.name} 副本` };
          void c.update({ ...sheet, definition: { ...sheet.definition, views: [...sheet.definition.views, next] } }).then(() => choose(next.id)).catch(fail);
        }}
        onDelete={source => {
          const views = sheet.definition.views.filter(candidate => candidate.id !== source.id);
          void c.update({ ...sheet, definition: { ...sheet.definition, views } }).then(() => choose(views[0].id)).catch(fail);
        }} onFieldAction={fieldAction} />}
      {fieldEdit && (
        <FieldSettings
          key={fieldEdit.field.id}
          field={fieldEdit.field}
          creating={!sheet.definition.fields.some(field => field.id === fieldEdit.field.id)}
          anchor={fieldEdit.anchor ?? anchorAt(document.activeElement!)}
          onSave={saveField}
          onClose={() => setFieldEdit(null)}
        />
      )}
      {settings && (
        <ViewSettings
          mode={settings.mode}
          initialFieldID={settings.fieldID}
          onFieldAction={(action, field, anchor) => { setSettings(null); fieldAction(action, field, anchor); }}
          anchor={settings.anchor}
          fields={fields}
          view={view}
          onSave={saveView}
          onClose={() => setSettings(null)}
        />
      )}
      {record && <SheetRecordDrawer title={sheet.title} view={view} fields={fields}
        row={c.rows.find(row => row.id === record.row.id) ?? record.row}
        detail={c.detailOptions(record.row.id)} overlay={c.overlay}
        column={record.column} trigger={record.trigger} onClose={() => setRecord(null)} />}
    </div>
  );
  if (embedded) return <EmbeddedSurface kind="table" label={sheet.title}
    surfaceKey={`${c.auth.workspaceId}:${embedKey || id}`}
    actions={draftActions}
    defaultHeight={view.kind === "grid" ? Math.min(520, 150 + Math.max(3, c.rows.length) * view.row_height) : 460}>
    {content}
  </EmbeddedSurface>;
  return (
    <WorkspaceShell
      sidebar={createNotebookSidebar(sheet.collection_id, sheet.document_id)}
      contextPanel={
        commentsOpen ? (
          <section className="p-4 [&>header]:mb-4 [&>header]:flex [&>header]:items-center [&>header]:justify-between" aria-label="文档评论">
            <header>
              <strong>评论</strong>
              <Button
                aria-label="收起评论"
                onClick={() => setCommentsOpen(false)} variant="ghost" size="icon"
              >
                <X size={16} />
              </Button>
            </header>
            <Suspense fallback={<p>正在读取评论…</p>}>
              {releaseFeatures.boardAndSheetCollaboration && <DocumentComments
                noteId={sheet.document_id}
                currentUserId={userID}
                canManage={canEdit}
              />}
            </Suspense>
          </section>
        ) : undefined
      }
      contentLayout="document"
      toolbarLayout="tabs"
      toolbar={<>{viewTabs}{actions}</>}
    >
      {content}
    </WorkspaceShell>
  );
}
