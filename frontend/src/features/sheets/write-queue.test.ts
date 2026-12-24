import { afterEach, expect, it, vi } from "vitest";
import { pendingRows, SheetWriteQueue, sheetWriter } from "./write-queue";
import type { Changes, Row } from "./model";

const notify = vi.hoisted(() => vi.fn());
vi.mock("../../shared/ui/Toast", () => ({ showToast: notify }));

const storage = "orbis.sheet-draft:owner:space:sheet";
const patch = (id: string, value: string) => ({ id, version: 4, values: { title: value } });
const row: Row = {
  id: "a", version: 4, values: { title: "initial", flag: true }, position: 1,
  created_by: null, updated_by: null, created_at_ms: 1, updated_at_ms: 1,
};
const controlled = () => {
  const pending: { request: Changes; resolve: () => void; reject: (error: Error) => void }[] = [];
  const submit = vi.fn((request: Changes) =>
    new Promise<void>((resolve, reject) => pending.push({ request, resolve, reject })));
  return { submit, pending };
};

afterEach(() => {
  vi.unstubAllGlobals();
  sessionStorage.clear();
  vi.restoreAllMocks();
  notify.mockClear();
});

it("schedules independent rows with bounded concurrency and orders dependent writes", async () => {
  const writer = new SheetWriteQueue(storage);
  const { submit, pending } = controlled();
  for (const id of ["a", "a", "b", "c", "d"]) writer.enqueue([patch(id, id)], 1, submit);
  expect(pending.map(item => item.request.records[0].id)).toEqual(["a", "b", "c"]);
  expect(pendingRows(writer.snapshot().requests)(row)).toMatchObject({ version: 6, values: { title: "a", flag: true } });
  expect(row.values.title).toBe("initial");
  const drained = writer.settled();
  pending[0].resolve();
  await Promise.resolve();
  expect(pending[3].request.records[0]).toMatchObject({ id: "a", version: 5 });
  pending[2].resolve();
  await Promise.resolve();
  expect(pending[4].request.records[0]).toMatchObject({ id: "d", version: 4 });
  for (const op of pending) op.resolve();
  await drained;
  expect(sessionStorage.getItem(storage)).toBeNull();
});

it("persists the exact operation chain, pauses on uncertainty and retries in order after reload", async () => {
  const writer = new SheetWriteQueue(storage);
  const { submit, pending } = controlled();
  writer.enqueue([patch("a", "First")], 3, submit);
  writer.enqueue([patch("a", "Second")], 3, submit);
  const journal = JSON.parse(sessionStorage.getItem(storage)!);
  pending[0].reject(new Error("回执丢失"));
  await Promise.resolve();
  expect(notify).toHaveBeenCalledTimes(1);
  expect(submit).toHaveBeenCalledTimes(1);
  expect(() => writer.enqueue([patch("b", "more")], 3, submit)).toThrow();
  expect(pendingRows(writer.snapshot().requests)(row).values.title).toBe("Second");
  const restored = new SheetWriteQueue(storage);
  restored.restore();
  expect(restored.snapshot().running).toBe(false);
  const retry = vi.fn(async (_request: Changes) => {});
  restored.retry(retry);
  await restored.settled();
  expect(retry.mock.calls.map(([operation]) => operation)).toEqual(journal);
  expect(retry.mock.calls[0][0]).toEqual(pending[0].request);
  expect(sessionStorage.getItem(storage)).toBeNull();
});

it("prevents partial batches and structural changes from passing earlier writes", async () => {
  const writer = new SheetWriteQueue(storage);
  const { submit, pending } = controlled();
  writer.enqueue([patch("a", "one")], 1, submit);
  writer.enqueue([patch("a", "two"), patch("b", "three")], 1, submit);
  writer.enqueue([patch("b", "four")], 1, submit);
  writer.enqueue([{ id: "c", version: 1, after_id: "a" }], 1, submit);
  writer.enqueue([patch("d", "five")], 1, submit);
  expect(() => writer.discard()).toThrow();
  for (let i = 0; i < 5; i++) {
    expect(pending).toHaveLength(i + 1);
    pending[i].resolve();
    await Promise.resolve();
  }
  await writer.settled();
  expect(pending[2].request.records[0].version).toBe(5);
});

it("does not suppress peer revisions between out-of-order receipts or refresh during recovery", async () => {
  const writer = new SheetWriteQueue(storage);
  expect(writer.needsRefresh(1)).toBe(false);
  const { submit, pending } = controlled();
  writer.enqueue([patch("a", "data")], 1, submit);
  expect(writer.needsRefresh(2)).toBe(false);
  pending[0].reject(new Error("timeout"));
  await Promise.resolve();
  expect(writer.needsRefresh(2)).toBe(false);
  writer.retry(async () => writer.committed(2));
  await writer.settled();
  expect(writer.needsRefresh(2)).toBe(false);
  writer.committed(4);
  writer.committed(3);
  expect(writer.needsRefresh(4)).toBe(false);
  writer.committed(7);
  writer.committed(5);
  expect(writer.needsRefresh(7)).toBe(true);
  expect(writer.needsRefresh(7)).toBe(false);
});

it("shares a writer between embeds only in the same authenticated session and scope", () => {
  const client = {};
  expect(sheetWriter(client, storage)).toBe(sheetWriter(client, storage));
  expect(sheetWriter(client, storage)).not.toBe(sheetWriter({}, storage));
  expect(sheetWriter(client, storage)).not.toBe(sheetWriter(client, storage + "-other"));
});

it("never sends an edit that cannot be kept locally", () => {
  const writer = new SheetWriteQueue(storage);
  const { submit } = controlled();
  vi.stubGlobal("sessionStorage", {
    getItem: () => null,
    setItem: () => { throw new Error("quota"); },
  });
  expect(() => writer.enqueue([patch("a", "unsaved")], 3, submit)).toThrow("quota");
  expect(submit).not.toHaveBeenCalled();
  expect(writer.snapshot().requests).toHaveLength(0);
});
