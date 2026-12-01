import { Button } from "@orbis/ui/button";
import type { ReactNode } from "react";
import { PanelRightClose } from "../../shared/ui/icons";
import { Link } from "react-router-dom";
import { DocumentAccessContext } from "../../shared/auth/use-auth-request";
import { useContext, useEffect, useState } from "react";
import { useStore } from "zustand";

import { authStore } from "../../shared/auth/auth-store";
import { EditorToolbarFrame } from "./editor/EditorToolbarHost";
import { createNotebookSidebar } from "./NotebookSectionMenu";
import { WorkspaceNavigation } from "../workspace/WorkspaceNavigation";
import { WorkspaceShell } from "../workspace/WorkspaceShell";
import { readDocumentContextOpen, writeDocumentContextOpen } from "./document-context-state";

type DocumentShellProps = {
  children: ReactNode;
  loading?: boolean;
  toolbar?: ReactNode;
  breadcrumb?: ReactNode;
  editorLayout?: boolean;
  pendingFormat?: ReactNode;
  contextPanel?: ReactNode;
  contextOpen?: boolean;
  onOpenContext?: () => void;
  createAction?: ReactNode;
  notebookId?: string;
  activeNoteId?: string;
};

export function DocumentShell({ children, loading = false, toolbar, breadcrumb, editorLayout = false, pendingFormat, contextPanel, contextOpen, onOpenContext, notebookId, activeNoteId, createAction }: DocumentShellProps) {
  const invited = useContext(DocumentAccessContext);
  const workspaceId = useStore(authStore, (state) => state.workspace?.id);
  const [storedContextOpen, setStoredContextOpen] = useState(() => workspaceId ? readDocumentContextOpen(workspaceId) : true);
  const isContextOpen = contextOpen ?? storedContextOpen;

  useEffect(() => {
    setStoredContextOpen(workspaceId ? readDocumentContextOpen(workspaceId) : true);
  }, [workspaceId]);

  function setContextOpen(next: boolean) {
    if (workspaceId) writeDocumentContextOpen(workspaceId, next);
    setStoredContextOpen(next);
  }

  if (invited) return <main className="flex h-dvh flex-col bg-background text-foreground">
    <header className="flex flex-wrap items-center justify-between gap-2 border-b p-3"><Link to="/collaborating-documents">与我协作</Link>{toolbar}</header>
    {editorLayout ? <EditorToolbarFrame pendingFormat={pendingFormat}>{children}</EditorToolbarFrame> : children}
  </main>;
  return (
    <WorkspaceShell
      loading={loading}
      sidebar={notebookId ? createNotebookSidebar(notebookId, activeNoteId, createAction) : { title: <h2>文档</h2>, content: <WorkspaceNavigation /> }}
      toolbar={toolbar}
      sectionTitle={breadcrumb}
      contentLayout={editorLayout ? "document" : "page"}
      contextPanel={contextPanel ? <div className="document-context-shell relative h-full">{contextPanel}{isContextOpen ? <Button type="button" className="document-context-close absolute top-3.5 end-3" aria-label="收起上下文面板" onClick={() => setContextOpen(false)} variant="ghost" size="icon"><PanelRightClose aria-hidden="true" size={16} /></Button> : null}</div> : undefined}
      contextOpen={isContextOpen}
      onOpenContext={isContextOpen ? undefined : () => { setContextOpen(true); onOpenContext?.(); }}
    >
      {editorLayout ? <EditorToolbarFrame pendingFormat={pendingFormat}>{children}</EditorToolbarFrame> : children}
    </WorkspaceShell>
  );
}
