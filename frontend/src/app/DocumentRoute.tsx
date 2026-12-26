import { lazy, Suspense, useContext, useMemo } from "react";
import { Navigate, useParams } from "react-router-dom";
import { useStore } from "zustand";
import { ButtonGroup } from "@orbis/ui/button-group";
import { Button } from "@orbis/ui/button";
import { MessageSquare, MoreHorizontal } from "@orbis/ui/icons";
import { BoardLoading } from "../features/boards/BoardLoading";
import { SheetLoading } from "../features/sheets/SheetLoading";
import { DocumentBreadcrumb, DocumentEditorHeading } from "../features/documents/editor/DocumentEditorHeading";
import { DocumentFormatToolbar } from "../features/documents/editor/DocumentFormatToolbar";
import { DocumentSaveStatus } from "../features/documents/editor/DocumentSaveStatus";
import { EditorLayout, EditorOutlineStore } from "../features/documents/editor/EditorLayout";
import { documentHeaderActionsClassName, editorCanvasClassName } from "../features/documents/editor/document-chrome";
import { LoadingState } from "../shared/ui/LoadingState";
import { WorkspaceLoadingPage } from "../features/workspace/WorkspaceLoadingPage";
import { DocumentShell } from "../features/documents/DocumentShell";
import { DocumentPendingContent, documentPendingChrome } from "../features/documents/DocumentPending";
import { isUnavailableResourceError } from "../features/documents/resource-errors";
import { useNote, useNotebook } from "../features/documents/queries";
import { resolveDocumentEditingAccess } from "../features/documents/document-editing-access";
import type { Note } from "../shared/api/schemas";
import { authStore } from "../shared/auth/auth-store";
import { DocumentAccessContext, DocumentUploadContext } from "../shared/auth/use-auth-request";
import { releaseFeatures } from "../shared/release-features";

const LegacyDocumentEditorPage = lazy(() => import("../features/documents/editor/LegacyDocumentEditorPage").then(module => ({ default: module.LegacyDocumentEditorPage })));
const SheetDocument = lazy(() => import("../features/sheets/SheetWorkspace").then(module => ({ default: module.SheetWorkspace })));
const BoardDocument = lazy(() => import("../features/boards/BoardEditor").then(module => ({ default: module.BoardEditor })));
const CollaborativeDocumentEditorPage = lazy(() => import("../features/documents/editor/CollaborativeDocumentEditorPage"));

function DocumentLoading({ note, noteId, canEdit }: { note?: Note; noteId: string; canEdit: boolean }) {
  const outline = useMemo(() => new EditorOutlineStore(), [noteId]);
  const invited = useContext(DocumentAccessContext);
  const notebook = useNotebook(invited ? undefined : note?.notebook_id);
  const title = note?.title || "文档";
  if (!note && !invited) return <WorkspaceLoadingPage loadingKind="document" />;
  if (!note) return <DocumentShell editorLayout breadcrumb={documentPendingChrome.sectionTitle} toolbar={documentPendingChrome.toolbar}>
    <DocumentPendingContent />
  </DocumentShell>;
  const toolbar = (
    <div className={documentHeaderActionsClassName}>
      <DocumentSaveStatus state="loading" />
      {(releaseFeatures.documentCollaboration || canEdit) && (
        <ButtonGroup variant="joined" aria-label="文档操作">
          {releaseFeatures.documentCollaboration && <Button disabled size="icon" variant="ghost" aria-label="评论与历史"><MessageSquare /></Button>}
          {canEdit && <Button disabled size="icon" variant="ghost" aria-label="更多文档操作"><MoreHorizontal /></Button>}
        </ButtonGroup>
      )}
    </div>
  );
  return (
    <DocumentShell editorLayout pendingFormat={canEdit ? <DocumentFormatToolbar /> : undefined} notebookId={note?.notebook_id} activeNoteId={noteId}
      breadcrumb={<DocumentBreadcrumb notebookId={note?.notebook_id} notebookTitle={notebook.data?.title} title={title} />}
      toolbar={toolbar}
    >
      <EditorLayout outlineStore={outline} pending>
        <article className={editorCanvasClassName}>
          <DocumentEditorHeading title={title} updatedAt={note?.updated_at_ms} />
          <LoadingState label="正在打开文档…" variant="editor-body" bones="document-body" />
        </article>
      </EditorLayout>
    </DocumentShell>
  );
}

const unavailableDocumentState = { resourceError: "无法打开文档：它不存在、已归档，或你没有访问权限。" };

/** Select a document runtime without importing another editor's implementation. */
export function DocumentRoute() {
  const { noteId = "" } = useParams();
  const note = useNote(noteId);
  const invited = useContext(DocumentAccessContext);
  const workspace = useStore(authStore, state => state.workspace);
  const { canEdit, needsDocumentUploadScope } = resolveDocumentEditingAccess(note.data, workspace, invited);
  if (isUnavailableResourceError(note.error)) return <Navigate to={invited ? "/collaborating-documents" : "/documents"} replace state={unavailableDocumentState} />;
  if (note.isPending) return <DocumentLoading noteId={noteId} canEdit={canEdit} />;
  const uploadDocumentId = needsDocumentUploadScope ? noteId : undefined;
  let runtime;
  if (note.data?.board_id) {
    const board = { title: note.data.title, collection_id: note.data.notebook_id, document_id: note.data.id };
    runtime = <Suspense fallback={<BoardLoading board={board} />}><BoardDocument key={note.data.id} id={note.data.board_id} document={board} /></Suspense>;
  } else if (note.data?.sheet_id) {
    const sheet = note.data;
    runtime = (
      <Suspense fallback={<SheetLoading canEdit={canEdit} title={sheet.title} notebookId={sheet.notebook_id} documentId={noteId} />}>
        <SheetDocument key={sheet.id} id={note.data.sheet_id} documentNote={sheet} />
      </Suspense>
    );
  } else {
    const Editor = note.data?.collaboration_available === true ? CollaborativeDocumentEditorPage : LegacyDocumentEditorPage;
    runtime = <Suspense fallback={<DocumentLoading note={note.data} noteId={noteId} canEdit={canEdit} />}><Editor /></Suspense>;
  }
  return <DocumentUploadContext.Provider value={uploadDocumentId}>{runtime}</DocumentUploadContext.Provider>;
}
