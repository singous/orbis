import { newUUID } from "../../shared/ids";
import { z } from "zod";

const schema = z.object({
  text: z.string().max(4000),
  documentIds: z.array(z.string().uuid()).max(5),
  pending: z.object({ id: z.string().uuid(), version: z.number().int().positive() }).nullable(),
});
export type Draft = z.infer<typeof schema>;

export function readDraft(key: string, source?: string): Draft {
  try {
    const saved = sessionStorage.getItem(key);
    const value = saved && schema.safeParse(JSON.parse(saved));
    if (value && value.success) return value.data;
  } catch { /* Storage is optional. */ }
  return { text: "", documentIds: source ? [source] : [], pending: null };
}

export function storeDraft(key: string, value: Draft) {
  try {
    if (!value.text && !value.documentIds.length) sessionStorage.removeItem(key);
    else sessionStorage.setItem(key, JSON.stringify(value));
  } catch { /* Keep editing in memory on restricted browsers. */ }
}

// Reuse the original body version as well as the ID after an uncertain response.
export function pendingDraft(value: Draft, version: number) {
  return { ...value, pending: value.pending ?? { id: newUUID(), version } };
}
