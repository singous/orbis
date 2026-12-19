import { z } from "zod";
import { ApiError, apiRequest, withRequestFeedback, workspacePath } from "../../shared/api/api-client";
import { authRequestOptions, type AuthRequestOptions } from "../../shared/auth/use-auth-request";

const id = z.string().uuid();
const version = z.number().int().positive();
const metadata = { id, version, created_at_ms: z.number().int(), updated_at_ms: z.number().int() };
export const avatars = ["tide", "sprout", "sun", "berry", "iris", "ink"] as const;

const profile = z.object({
  ...metadata, name: z.string(), role: z.string(), avatar: z.enum(avatars),
  instructions: z.string(), is_primary: z.boolean(), is_archived: z.boolean(),
});
const runStatus = z.enum(["queued", "running", "succeeded", "failed", "cancelled"]);
const task = z.object({
  ...metadata, bot_id: id, title: z.string(), status: z.enum(["draft", "cancelled"]), run_status: runStatus.optional(),
});
const source = z.object({ id, title: z.string(), version, changed: z.boolean() });
const target = z.object({ id, name: z.string(), revision: z.string() });
const run = z.object({
  id, task_version: version, model_name: z.string(),
  status: runStatus,
  reply: z.string(), failure: z.string(), hidden: z.boolean(),
  queued_at_ms: z.number().int(), finished_at_ms: z.number().int().nullable(),
});
const brief = z.object({
  runs: z.array(run),
  task, role: z.string(), instructions: z.string(),
  messages: z.array(z.object({ position: version, body: z.string(), created_at_ms: z.number().int() })),
  sources: z.array(source),
  unavailable_sources: z.number().int().nonnegative(),
});
const context = brief.omit({ sources: true, runs: true }).extend({
  target: target.optional(),
  materials: z.array(z.object({
    source, excerpts: z.array(z.object({ block_id: id, revision: version, text: z.string(), truncated: z.boolean() })),
  })),
});
const receipt = z.object({ bot_id: id, task_id: id.nullable(), version });
const pagination = z.object({ page: version, page_size: version, total: z.number().int().nonnegative() });
const roster = z.object({ items: z.array(profile), pagination });
const history = z.object({ items: z.array(task), pagination });

export type Profile = z.infer<typeof profile>;
export type ProfileFields = Pick<Profile, "name" | "avatar" | "role" | "instructions">;
export type Task = z.infer<typeof task>;
export type Brief = z.infer<typeof brief>;
export type Run = z.infer<typeof run>;
export type ModelTarget = z.infer<typeof target>;
export function activeRun(status: Run["status"] | undefined) {
  return status === "queued" || status === "running";
}
export type TaskContext = z.infer<typeof context>;
export type Source = Pick<Brief["sources"][number], "id" | "title">;
export type Receipt = z.infer<typeof receipt>;
export type ProfileAction = "make_primary" | "archive" | "restore";

function path(auth: AuthRequestOptions, botId?: string, taskId?: string) {
  const bot = botId ? `/${id.parse(botId)}` : "";
  const work = taskId ? `/tasks/${id.parse(taskId)}` : "";
  return workspacePath(auth, `/bots${bot}${work}`);
}

export async function getRoster(auth: AuthRequestOptions, archived: boolean, page: number, signal?: AbortSignal) {
  return roster.parse(await apiRequest(`${path(auth)}?archived=${archived}&page=${page}&page_size=25`, { ...authRequestOptions(auth), signal }));
}

export async function getBot(auth: AuthRequestOptions, botId: string, signal?: AbortSignal) {
  return profile.parse(await apiRequest(path(auth, botId), { ...authRequestOptions(auth), signal }));
}

export async function getTasks(auth: AuthRequestOptions, botId: string, page: number, signal?: AbortSignal) {
  return history.parse(await apiRequest(`${path(auth, botId)}/tasks?page=${page}&page_size=20`, { ...authRequestOptions(auth), signal }));
}

export async function getBrief(auth: AuthRequestOptions, botId: string, taskId: string, signal?: AbortSignal) {
  return brief.parse(await apiRequest(path(auth, botId, taskId), { ...authRequestOptions(auth), signal }));
}

export async function getTaskContext(auth: AuthRequestOptions, work: Task, signal?: AbortSignal) {
  const url = path(auth, work.bot_id, work.id) + `/context?version=${work.version}`;
  return context.parse(await apiRequest(url, { ...authRequestOptions(auth), signal }));
}

export type Change =
  | { type: "create"; fields: ProfileFields }
  | { type: "edit"; bot: Profile; fields: ProfileFields }
  | { type: "profile"; bot: Profile; action: ProfileAction }
  | { type: "draft"; bot: Profile; text: string; ids: string[] }
  | { type: "message"; task: Task; text: string }
  | { type: "edit-message"; task: Task; position: number; text: string }
  | { type: "sources"; task: Task; ids: string[] }
  | { type: "generate"; task: Task; target: ModelTarget }
  | { type: "state"; task: Task; action: "cancel" | "reopen" };

export function command(auth: AuthRequestOptions, change: Change) {
  switch (change.type) {
    case "create": return { url: path(auth), method: "POST", data: change.fields };
    case "edit": return { url: path(auth, change.bot.id), method: "PUT", data: { ...change.fields, expected_version: change.bot.version } };
    case "profile": return { url: path(auth, change.bot.id), method: "PATCH", data: { action: change.action, expected_version: change.bot.version } };
    case "draft": return { url: path(auth, change.bot.id) + "/tasks", method: "POST", data: { body: change.text, bot_version: change.bot.version, document_ids: change.ids } };
    case "message": return { url: path(auth, change.task.bot_id, change.task.id) + "/messages", method: "POST", data: { body: change.text, expected_version: change.task.version } };
    case "edit-message": return { url: path(auth, change.task.bot_id, change.task.id) + `/messages/${change.position}`, method: "PUT", data: { body: change.text, expected_version: change.task.version } };
    case "sources": return { url: path(auth, change.task.bot_id, change.task.id) + "/sources", method: "PUT", data: { document_ids: change.ids, expected_version: change.task.version } };
    case "generate": return { runTask: change.task, url: path(auth, change.task.bot_id, change.task.id) + "/runs", method: "POST", data: {
      expected_version: change.task.version, model_id: change.target.id, model_revision: change.target.revision,
    } };
    case "state": return { url: path(auth, change.task.bot_id, change.task.id), method: "PATCH", data: { action: change.action, expected_version: change.task.version } };
  }
}

export async function getBotReceipt(auth: AuthRequestOptions, operationId: string, signal: AbortSignal) {
  const url = workspacePath(auth, `/bot-operations/${id.parse(operationId)}`);
  return receipt.parse(await apiRequest(url, { ...authRequestOptions(auth), feedback: { ...auth.feedback, error: false }, signal, cache: "no-store" }));
}

export async function submit(auth: AuthRequestOptions, request: ReturnType<typeof command>, operationId: string) {
  return withRequestFeedback(auth, async scoped => {
    try {
      return receipt.parse(await apiRequest(request.url, {
        ...authRequestOptions(scoped), method: request.method, body: { ...request.data, operation_id: operationId },
      }));
    } catch (error) {
      // A disconnected client cannot infer whether a potentially billable run
      // was already accepted. Read its receipt once and never replay the POST.
      const task = request.runTask;
      if (!task || scoped.canNotify?.() === false || (error instanceof ApiError && error.status < 500)) throw error;
      const saved = await getBotReceipt(scoped, operationId, AbortSignal.timeout(5000)).catch(() => null);
      if (saved?.task_id === task.id && saved.bot_id === task.bot_id && saved.version === task.version + 1) return saved;
      throw error;
    }
  });
}
