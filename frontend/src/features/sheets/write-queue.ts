import { z } from "zod";
import { newUUID } from "../../shared/ids";
import { reportError } from "../../shared/api/request-feedback";
import { valueSchema, type Changes, type Patch, type Row } from "./model";

const MAX_IN_FLIGHT = 3;
const operation = z.object({
  operation_id: z.string().min(1),
  schema_version: z.number().int().positive(),
  records: z.array(z.object({
    id: z.string().min(1),
    version: z.number().int().nonnegative(),
    values: z.record(valueSchema).optional(),
    before_id: z.string().optional(),
    after_id: z.string().optional(),
    delete: z.boolean().optional(),
  }).strict()).min(1),
}).strict();

type Submit = (request: Changes) => Promise<void>;
type State = {
  requests: Changes[];
  running: boolean;
  error: string;
  discarded: number;
};

export function structural(patch: Patch) {
  return !patch.version || !!(patch.delete || patch.before_id || patch.after_id);
}

export function pendingRows(requests: Changes[]) {
  const edits = new Map<string, Patch>();
  for (const { records } of requests) {
    for (const patch of records) {
      if (structural(patch)) continue;
      const prior = edits.get(patch.id);
      edits.set(patch.id, { ...patch, values: { ...prior?.values, ...patch.values } });
    }
  }
  return (row: Row): Row => {
    const patch = edits.get(row.id);
    return patch
      ? { ...row, version: patch.version + 1, values: { ...row.values, ...patch.values } }
      : row;
  };
}

// A request is immutable from admission through retry. Further edits to a row
// target the version that its predecessor will create. A conflict stops the
// queue before dependent edits can reach the server.
export class SheetWriteQueue {
  private listeners = new Set<() => void>();
  private active = new Set<Changes>();
  private state: State = { requests: [], running: false, error: "", discarded: 0 };
  private submit?: Submit;
  private revision?: number;
  private own = new Set<number>();

  committed(revision: number) {
    if (revision > (this.revision ?? 0)) this.own.add(revision);
  }

  // Polls can overtake HTTP receipts. Account for every intervening commit,
  // including edits by a peer in between two of our own writes.
  needsRefresh(revision: number) {
    if (this.state.running || this.state.requests.length) return false;
    const previous = this.revision;
    if (previous !== undefined && previous >= revision) return false;
    this.revision = revision;
    let own = 0;
    for (const value of this.own) {
      if (value <= revision) {
        this.own.delete(value);
        own++;
      }
    }
    return previous !== undefined && revision - previous !== own;
  }

  private loaded = false;
  private encoded: string | null = null;

  constructor(private readonly key: string) {}

  snapshot = () => this.state;
  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  };

  private publish(patch: Partial<State>) {
    this.state = { ...this.state, ...patch, running: this.active.size > 0 };
    this.listeners.forEach(listener => listener());
  }

  restore() {
    if (this.loaded) return;
    this.loaded = true;
    try {
      this.encoded = sessionStorage.getItem(this.key);
      if (this.encoded === null) return;
      const value: unknown = JSON.parse(this.encoded);
      const requests = z.array(operation).min(1).parse(Array.isArray(value) ? value : [value]);
      this.publish({ requests, error: "发现尚未确认的修改，请重试保存。" });
    } catch {
      const error = "无法读取本机草稿。";
      this.publish({ error });
      reportError(error);
    }
  }

  private persist(requests: Changes[]) {
    if (sessionStorage.getItem(this.key) !== this.encoded)
      throw new Error("本机草稿已发生变化，请重新打开数据表。");
    const value = requests.length === 1 ? requests[0] : requests;
    const encoded = requests.length ? JSON.stringify(value) : null;
    if (encoded === null) sessionStorage.removeItem(this.key);
    else sessionStorage.setItem(this.key, encoded);
    this.encoded = encoded;
  }

  enqueue(patches: Patch[], schema: number, submit: Submit) {
    this.restore();
    if (this.state.error) throw new Error("请先处理尚未确认的修改");
    const nextVersion = new Map<string, number>();
    for (const item of this.state.requests) {
      for (const row of item.records) nextVersion.set(row.id, row.version + 1);
    }
    const request: Changes = {
      operation_id: newUUID(), schema_version: schema,
      records: structuredClone(patches.map(patch => ({
        ...patch, version: nextVersion.get(patch.id) ?? patch.version,
      }))),
    };
    const requests = [...this.state.requests, request];
    // Do not leave the cell if storage is unavailable or over quota.
    this.persist(requests);
    this.submit = submit;
    this.publish({ requests });
    this.drain();
    return request;
  }

  async settled() {
    if (this.state.running) await new Promise<void>(resolve => {
      const release = this.subscribe(() => {
        if (!this.state.running && (this.state.error || !this.state.requests.length)) {
          release();
          resolve();
        }
      });
    });
    if (this.state.requests.length || this.state.error) throw new Error("请先处理尚未确认的修改");
  }

  retry(submit: Submit) {
    if (this.active.size || !this.state.requests.length) return;
    this.submit = submit;
    this.publish({ error: "" });
    this.drain();
  }

  discard() {
    if (this.active.size) throw new Error("仍有请求正在保存");
    this.persist([]);
    sessionStorage.removeItem(this.key + ":cell");
    this.publish({ requests: [], error: "", discarded: this.state.discarded + 1 });
  }

  private drain() {
    if (this.state.error || !this.submit) return;
    const reserved = new Set<string>();
    for (const request of this.state.requests) {
      if (this.active.size >= MAX_IN_FLIGHT) return;
      // Inserts, deletes and moves may reference other rows. Keep them
      // ordered with respect to both earlier and later operations.
      const barrier = request.records.some(structural);
      if (barrier && reserved.size) break;
      const blocked = request.records.some(row => reserved.has(row.id));
      for (const row of request.records) reserved.add(row.id);
      if (!blocked && !this.active.has(request)) {
        this.active.add(request);
        this.publish({});
        void this.send(request, this.submit);
      }
      if (barrier) break;
    }
  }

  private async send(request: Changes, submit: Submit) {
    try {
      await submit(request);
      const requests = this.state.requests.filter(item => item !== request);
      this.persist(requests);
      this.active.delete(request);
      this.publish({ requests });
      this.drain();
    } catch (cause) {
      this.active.delete(request);
      this.publish({ error: cause instanceof Error ? cause.message : "保存失败" });
      reportError(cause);
    }
  }
}

// Multiple embeds and route remounts in the same authenticated query session
// must see the same writer, including an in-flight unacknowledged operation.
const sessions = new WeakMap<object, Map<string, WeakRef<SheetWriteQueue>>>();
export function sheetWriter(session: object, key: string) {
  let writers = sessions.get(session);
  if (!writers) sessions.set(session, writers = new Map());
  const current = writers.get(key)?.deref();
  if (current) return current;
  for (const [id, ref] of writers) if (!ref.deref()) writers.delete(id);
  const writer = new SheetWriteQueue(key);
  writers.set(key, new WeakRef(writer));
  return writer;
}
