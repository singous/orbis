import { useQuery } from "@tanstack/react-query";
import { Link, useParams } from "react-router-dom";
import { DocumentAccessContext, useAuthRequest } from "../shared/auth/use-auth-request";
import { getCollaboratorAccess } from "../features/sharing/collaborators-api";
import { lazy } from "react";

const DocumentRoute = lazy(() => import("./DocumentRoute").then(module => ({ default: module.DocumentRoute })));

export function CollaboratorDocumentRoute() {
  const { noteId = "" } = useParams();
  const auth = useAuthRequest();
  const access = useQuery({
    queryKey: ["collaborator-access", noteId],
    queryFn: () => getCollaboratorAccess(noteId, auth),
    retry: false,
  });
  if (access.isPending)
    return (
      <p role="status" className="p-8">
        正在打开协作文档…
      </p>
    );
  if (access.isError)
    return (
      <main className="p-8">
        <p role="alert">{access.error.message}</p>
        <Link to="/collaborating-documents">返回与我协作</Link>
      </main>
    );
  return (
    <DocumentAccessContext.Provider
      value={{ documentId: noteId, workspaceId: access.data.workspace_id, role: access.data.role }}
    >
      <DocumentRoute />
    </DocumentAccessContext.Provider>
  );
}
