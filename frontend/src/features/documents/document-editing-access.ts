import type { Note, Workspace } from "../../shared/api/schemas";
import { canMutateWorkspaceContent } from "../workspace/capabilities";

export function resolveDocumentEditingAccess(
  note: Pick<Note, "collaborator_access"> | undefined,
  workspace: Workspace | null,
  invitation: { role: string } | null,
) {
  const workspaceCanEdit = canMutateWorkspaceContent(workspace);
  const roleCanEdit = invitation ? invitation.role !== "viewer" : workspaceCanEdit;
  // Older note responses omit can_edit. An explicit false from the server is authoritative.
  const canEdit = note?.collaborator_access?.can_edit ?? roleCanEdit;

  return {
    canEdit,
    canUseWorkspaceActions: !invitation && workspaceCanEdit,
    needsDocumentUploadScope: canEdit && !workspaceCanEdit,
  };
}
