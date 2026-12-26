import {
  useInfiniteQuery,
  useQuery,
  useQueryClient,
  infiniteQueryOptions,
} from "@tanstack/react-query";
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { useStore } from "zustand";
import { authStore } from "../../shared/auth/auth-store";
import { ApiError } from "../../shared/api/api-client";
import { useAuthRequest } from "../../shared/auth/use-auth-request";
import { PAGE_SIZE } from "./model";
import { sheetAPI } from "./api";
import { acknowledgeCellDraft, readCellDraft } from "./cell-draft";
import type { Changes, Patch, Row, Sheet, View } from "./model";
import { releaseFeatures } from "../../shared/release-features";
import { applyReceipt, queryVersion, refreshData, refreshExpandedViews, shareColumn, shareGrid, type GridPages, type GridPage, type PageParam, type Scope } from "./sheet-cache";
import { boardGroups } from "./grouping";
import { pendingRows, sheetWriter, structural } from "./write-queue";

// Changes in query identity, acknowledged writes and revision polls drive
// invalidation. Time alone must not replay a ten-page window on tab return.
const VIEW_FRESH_MS = Infinity;

export function sheetBoardQueryKey(workspaceId: string | null | undefined, sheetId: string, viewId: string) {
  return ["sheets", workspaceId, sheetId, "board", viewId] as const;
}

export function boardColumnQuery(
  api: ReturnType<typeof sheetAPI>, workspaceId: string | null | undefined, sheet: Sheet,
  view: View, search: string, groupId: string, cursor: string,
) {
  return {
    queryKey: [...sheetBoardQueryKey(workspaceId, sheet.id, view.id),
      queryVersion(sheet, view), sheet.order_revision ?? 0, search, groupId, cursor],
    structuralSharing: shareColumn,
    queryFn: async ({ signal }: { signal: AbortSignal }) => {
      // 同一轮挂载即取消的订阅（如 StrictMode 的首次挂载）无需发出网络请求。
      await Promise.resolve();
      signal.throwIfAborted();
      return api.records(sheet.id, view.id, cursor, search, groupId, signal);
    },
    staleTime: VIEW_FRESH_MS,
    gcTime: 60_000,
  };
}

export function useSheet(id: string, viewId: string, search: string) {
  const auth = useAuthRequest(),
    client = useQueryClient();
  const api = useMemo(() => sheetAPI(auth), [auth]);
  const scope = useMemo<Scope>(() => ["sheets", auth.workspaceId, id], [auth.workspaceId, id]);
  const userID = useStore(authStore, state => state.user?.id);
  const draftKey = `orbis.sheet-draft:${userID}:${auth.workspaceId}:${id}`;
  const writer = useMemo(() => sheetWriter(client, draftKey), [client, draftKey]);
  const writes = useSyncExternalStore(writer.subscribe, writer.snapshot);
  const overlay = useMemo(() => pendingRows(writes.requests), [writes.requests]);
  useEffect(() => writer.restore(), [writer]);
  const unsaved = writes.requests.length > 0;
  useEffect(() => {
    if (!unsaved) return;
    const warn = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = true;
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [unsaved]);
  const meta = useQuery({
    queryKey: [...scope, "meta"],
    queryFn: async ({ signal }) => {
      await Promise.resolve();
      signal.throwIfAborted();
      const incoming = await api.get(id, signal);
      const current = client.getQueryData<Sheet>([...scope, "meta"]);
      if (current && (current.version > incoming.version ||
          (current.order_revision ?? 0) > (incoming.order_revision ?? 0))) return current;
      // A metadata poll may see our move before its receipt arrives. Let
      // the receipt rekey the current window before changing its order.
      if (current && current.order_revision !== incoming.order_revision &&
          writer.snapshot().requests.some(op => op.records.some(r => r.before_id || r.after_id)))
        return current;
      return incoming;
    },
    refetchInterval: query => query.state.status === "error" ? false : 3000,
  });
  const view =
    meta.data?.definition.views.find((v) => v.id === viewId) ??
    meta.data?.definition.views[0];
  const revision = (target?: View) => [queryVersion(meta.data, target), meta.data?.order_revision ?? 0, search];
  function gridOptions(target: View | undefined, reader = api) {
    return infiniteQueryOptions<
      GridPage, Error, GridPages, readonly unknown[], PageParam
    >({
      queryKey: [...scope, "records", target?.id, ...revision(target)],
      initialPageParam: { cursor: "", offset: 0 },
      queryFn: ({ pageParam, signal }) =>
        reader.records(id, target!.id, pageParam.cursor, search, undefined, signal, pageParam.anchor),
      getNextPageParam: (last, _pages, previous) =>
        last.next_cursor || last.after ? { cursor: last.next_cursor, anchor: last.after, offset: previous.offset + last.items.length } : undefined,
      getPreviousPageParam: (first, _pages, previous) =>
        first.previous_cursor || first.before ? { cursor: first.previous_cursor, anchor: first.before, offset: Math.max(0, previous.offset - PAGE_SIZE) } : undefined,
      structuralSharing: shareGrid,
      maxPages: 10,
      staleTime: VIEW_FRESH_MS,
    });
  }
  function statsOptions(target: View | undefined, reader = api) {
    return {
      queryKey: [...scope, "stats", target?.id, ...revision(target)],
      queryFn: ({ signal }: { signal: AbortSignal }) => reader.stats(id, target!.id, search, signal),
      staleTime: VIEW_FRESH_MS,
    };
  }
  // 看板和详情共用所在列的记录，无需另取未分组的整页。
  const pages = useInfiniteQuery({
    ...gridOptions(view),
    enabled: view?.kind === "grid",
  });
  // A deleted boundary or a changed sort key cannot be retried with the
  // same pageParams. Drop the stale window once, keeping other views live.
  useEffect(() => {
    if (!(pages.error instanceof ApiError) || pages.error.status !== 422 || !pages.data) return;
    void client.resetQueries({ queryKey: gridOptions(view).queryKey, exact: true });
    void client.invalidateQueries({ queryKey: [...scope, "meta"] });
  }, [client, scope, pages.error, pages.data, view, search]);
  // 仅在分页内容变动时重建记录序列，保留分组布局和虚拟行的测量结果。
  const rows = useMemo(() => {
    const byId = new Map<string, Row>();
    for (const page of pages.data?.pages ?? []) {
      for (const row of page.items) byId.set(row.id, overlay(row));
    }
    return Array.from(byId.values());
  }, [pages.data, overlay]);
  const stats = useQuery({ ...statsOptions(view), enabled: Boolean(view) });

  function prefetchView(target: View) {
    const sheet = meta.data;
    if (!sheet || target.id === view?.id || auth.canNotify?.() === false) return;
    if (client.getQueryData(statsOptions(target).queryKey) !== undefined) return;
    const background = sheetAPI({ ...auth, feedback: { error: false } });
    const silent = { silent: true };
    void client.prefetchQuery({ ...statsOptions(target, background), meta: silent });
    if (target.kind === "grid") {
      void client.prefetchInfiniteQuery({ ...gridOptions(target, background), meta: silent });
      return;
    }
    const field = sheet.definition.fields.find(item => item.id === target.group_field_id);
    if (!field) return;
    // 只预取首屏附近的分组，列很多时仍由可见性观察器按需加载。
    for (const group of boardGroups(target, field).slice(0, 3).map(option => option.id)) {
      void client.prefetchQuery({
        ...boardColumnQuery(background, auth.workspaceId, sheet, target, search, group, ""),
        meta: silent,
      });
    }
  }

  const forms = useQuery({
    queryKey: [...scope, "forms"],
    enabled: releaseFeatures.sheetForms,
    queryFn: ({ signal }) => api.forms(id, signal),
  });
  const [updating, setUpdating] = useState(false);
  const [error, setError] = useState("");
  const [confirmedRows, setConfirmedRows] = useState<Row[]>([]);
  const lock = useRef(false);
  const previous = useRef<Sheet | undefined>(undefined);
  const refresh = useCallback(async () => {
    await client.invalidateQueries({ queryKey: scope });
  }, [client, scope]);

  useEffect(() => {
    const current = meta.data;
    if (!current) return;
    const prior = previous.current;
    if (prior && prior.id === id && prior.version !== current.version)
      refreshExpandedViews(client, scope, prior, current);
    previous.current = current;
    if (writer.needsRefresh(current.data_revision)) void refreshData(client, scope);
  }, [client, id, scope, meta.data, writer, writes.running, writes.requests.length]);

  const submit = useCallback(async (attempt: Changes) => {
    if (auth.canNotify?.() === false) throw new Error("会话已变化，请重新打开原工作空间后重试");
    const result = await api.change(id, attempt);
    writer.committed(result.data_revision);
    acknowledgeCellDraft(`${draftKey}:cell`, result.records);
    if (auth.canNotify?.() === false) return;
    applyReceipt(client, scope, attempt, result);
    setConfirmedRows(result.records);
  }, [api, auth, client, draftKey, id, scope, writer]);

  const schemaVersion = meta.data?.schema_version;
  const change = useCallback(async (patches?: Patch[]) => {
    if (lock.current || !schemaVersion) throw new Error("请等待表格配置保存完成");
    setError("");
    if (!patches) return writer.retry(submit);
    writer.enqueue(patches, schemaVersion, submit);
  }, [schemaVersion, submit, writer]);

  async function update(next: Sheet) {
    if (lock.current) throw new Error("正在保存，请稍候");
    lock.current = true;
    setUpdating(true);
    setError("");
    try {
      await writer.settled();
      const saved = await api.update(next);
      client.setQueryData([...scope, "meta"], saved);
      if (saved.title !== meta.data?.title) {
        void client.invalidateQueries({ queryKey: ["sheet-directory", auth.workspaceId] });
        void client.invalidateQueries({ queryKey: ["note-tree"] });
        void client.invalidateQueries({ queryKey: ["note", saved.document_id] });
      }
      return saved;
    } catch (e) {
      setError(e instanceof Error ? e.message : "保存失败");
      throw e;
    } finally {
      lock.current = false;
      setUpdating(false);
    }
  }
  function detailOptions(recordID: string) {
    return {
      queryKey: [...scope, "detail", recordID, schemaVersion],
      queryFn: async ({ signal }: { signal: AbortSignal }) => {
        await Promise.resolve();
        signal.throwIfAborted();
        return api.record(id, recordID, signal);
      },
      staleTime: VIEW_FRESH_MS,
    };
  }
  async function loadRecord(row: Row) {
    const complete = meta.data?.definition.fields.every(f => f.id in row.values);
    return complete ? row : overlay(await client.fetchQuery(detailOptions(row.id)));
  }
  function discard() {
    writer.discard();
    if (meta.data) writer.needsRefresh(meta.data.data_revision);
    setConfirmedRows([]);
    setError("");
    void refreshData(client, scope);
  }
  const hasPending = !!writes.error;
  const busy = updating || (writes.running &&
    (hasPending || writes.requests.some(item => item.records.some(structural))));
  return {
    api, auth, draftKey, search, meta, view, prefetchView, pages, stats, forms,
    confirmedRows, overlay, hasPending, detailOptions, loadRecord,
    discardVersion: writes.discarded,
    exportDraft: () => JSON.stringify({
      operations: writes.requests, cell: readCellDraft(`${draftKey}:cell`),
    }, null, 2),
    rowOffset: pages.data?.pageParams[0]?.offset ?? 0,
    rows, busy, saving: updating || writes.running,
    error: writes.error || error, setError, change, update, refresh, discard,
  };
}
export type SheetController = ReturnType<typeof useSheet>;
