import { expect, it } from "vitest";
import type { Workspace } from "../../shared/api/schemas";
import { resolveDocumentEditingAccess } from "./document-editing-access";

const owner: Workspace = { id: "workspace", name: "Space", role: "owner", created_at_ms: 1, updated_at_ms: 1 };

it("uses an explicit document grant before falling back to the role of the current entry point", () => {
  const denied = { collaborator_access: { view: true, manage: false, can_edit: false } };
  expect(resolveDocumentEditingAccess(denied, owner, null)).toEqual({
    canEdit: false, canUseWorkspaceActions: true, needsDocumentUploadScope: false,
  });
  const allowed = { collaborator_access: { view: false, manage: false, can_edit: true } };
  expect(resolveDocumentEditingAccess(allowed, { ...owner, role: "viewer" }, null)).toEqual({
    canEdit: true, canUseWorkspaceActions: false, needsDocumentUploadScope: true,
  });
});

it("uses invitation rights for an invited editor and keeps workspace actions scoped to the workspace route", () => {
  expect(resolveDocumentEditingAccess(undefined, owner, { role: "viewer" })).toEqual({
    canEdit: false, canUseWorkspaceActions: false, needsDocumentUploadScope: false,
  });
  expect(resolveDocumentEditingAccess(undefined, null, { role: "editor" })).toEqual({
    canEdit: true, canUseWorkspaceActions: false, needsDocumentUploadScope: true,
  });
  expect(resolveDocumentEditingAccess(undefined, owner, null)).toEqual({
    canEdit: true, canUseWorkspaceActions: true, needsDocumentUploadScope: false,
  });
});
