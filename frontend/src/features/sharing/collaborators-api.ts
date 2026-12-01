import { z } from "zod";
import { withRequestFeedback } from "../../shared/api/request-feedback";
import { apiRequest, workspacePath } from "../../shared/api/api-client";
import { authRequestOptions, type AuthRequestOptions } from "../../shared/auth/use-auth-request";

const user = z.object({ id: z.string().uuid(), name: z.string(), email: z.string() });
const role = z.enum(["viewer", "editor"]);
export const invitationLink = z.object({
  document_id: z.string(),
  role,
  require_approval: z.boolean(),
  version: z.number(),
  path: z.string(),
});
const management = z.object({
  can_manage: z.boolean(),
  members: z.array(user.extend({ role, created_at_ms: z.number() })),
  requests: z.array(user.extend({ role, version: z.number(), created_at_ms: z.number() })),
  link: invitationLink.nullable(),
});
export const collaboratorAccess = z.object({
  document_id: z.string().uuid(),
  workspace_id: z.string().uuid(),
  title: z.string(),
  role: z.string(),
});
export type CollaboratorAccess = z.infer<typeof collaboratorAccess>;
export type InvitationLink = z.infer<typeof invitationLink>;
export const collaboratorPath = (id: string, auth: AuthRequestOptions) => workspacePath(auth, `/documents/${id}`);
export async function getCollaborators(id: string, auth: AuthRequestOptions) {
  return management.parse(await apiRequest(`${collaboratorPath(id, auth)}/collaborators`, authRequestOptions(auth)));
}
export async function findCollaboratorUsers(id: string, query: string, auth: AuthRequestOptions, signal?: AbortSignal) {
  return withRequestFeedback(auth, async context => {
    const result = await apiRequest(`${collaboratorPath(id, context)}/collaborator-users?q=${encodeURIComponent(query)}`, {
      ...authRequestOptions(context), signal,
    });
    return z.object({ items: z.array(user) }).parse(result).items;
  });
}
export async function addCollaborator(id: string, user: string, role: string, auth: AuthRequestOptions) {
  await apiRequest(`${collaboratorPath(id, auth)}/collaborators/${user}`, {
    ...authRequestOptions(auth),
    method: "PUT",
    body: { role },
  });
}
export async function removeCollaborator(id: string, user: string, auth: AuthRequestOptions) {
  await apiRequest(`${collaboratorPath(id, auth)}/collaborators/${user}`, {
    ...authRequestOptions(auth),
    method: "DELETE",
  });
}
export async function saveInvitationLink(
  id: string,
  input: { role: string; require_approval: boolean; expected_version: number; reset: boolean },
  auth: AuthRequestOptions,
) {
  return invitationLink.parse(
    await apiRequest(`${collaboratorPath(id, auth)}/invitation-link`, {
      ...authRequestOptions(auth),
      method: "PUT",
      body: input,
    }),
  );
}
export async function decideJoinRequest(
  id: string,
  user: string,
  version: number,
  approve: boolean,
  auth: AuthRequestOptions,
) {
  await apiRequest(`${collaboratorPath(id, auth)}/join-requests/${user}/decision`, {
    ...authRequestOptions(auth),
    method: "POST",
    body: { expected_version: version, approve },
  });
}
export async function joinDocument(token: string, auth: AuthRequestOptions) {
  return collaboratorAccess
    .extend({ status: z.enum(["joined", "pending", "rejected"]) })
    .parse(
      await apiRequest(`/v1/document-invitations/${encodeURIComponent(token)}/join`, {
        ...authRequestOptions(auth),
        method: "POST",
      }),
    );
}
export async function getCollaboratorAccess(id: string, auth: AuthRequestOptions) {
  return collaboratorAccess.parse(await apiRequest(`/v1/collaborating-documents/${id}`, authRequestOptions(auth)));
}
export async function sharedDocuments(auth: AuthRequestOptions) {
  return z
    .object({ items: z.array(collaboratorAccess) })
    .parse(await apiRequest("/v1/collaborating-documents", authRequestOptions(auth))).items;
}
