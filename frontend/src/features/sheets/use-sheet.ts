import {
  useInfiniteQuery,
  useQuery,
  useQueryClient,
  infiniteQueryOptions,
  type InfiniteData,
} from "@tanstack/react-query";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useStore } from "zustand";
import { authStore } from "../../shared/auth/auth-store";
import { useAuthRequest } from "../../shared/auth/use-auth-request";
import { newUUID } from "../../shared/ids";
import { sheetAPI, type RecordPage } from "./api";
import { acknowledgeCellDraft, readCellDraft } from "./cell-draft";
import type { Changes, Patch, Row, Sheet, View } from "./model";
import { releaseFeatures } from "../../shared/release-features";
import { reportError } from "../../shared/api/request-feedback";

type RecordPageParam = { cursor: string; offset: number };
const VIEW_FRESH_MS = 15_000;

export function sheetBoardQueryKey(workspaceId: string | null | undefined, sheetId: string, viewId: string) {
  return ["sheets", workspaceId, sheetId, "board", viewId] as const;
}

export function boardColumnQuery(
  api: ReturnType<typeof sheetAPI>, workspaceId: string | null | undefined, sheet: Sheet,
  viewId: string, search: string, groupId: string, cursor: string,
) {
  return {
    queryKey: [...sheetBoardQueryKey(workspaceId, sheet.id, viewId),
      sheet.version, sheet.order_revision ?? 0, groupId, search, cursor],
    queryFn: async ({ signal }: { signal: AbortSignal }) => {
      // 同一轮挂载即取消的订阅（如 StrictMode 的首次挂载）无需发出网络请求。
      await Promise.resolve();
      signal.throwIfAborted();
      return api.records(sheet.id, viewId, cursor, search, groupId, signal);
    },
    staleTime: VIEW_FRESH_MS,
    gcTime: 60_000,
  };
}

export function useSheet(id: string, viewId: string, search: string) {
  const auth = useAuthRequest(),
    client = useQueryClient();
  const api = useMemo(() => sheetAPI(auth), [auth]);
  const scope = ["sheets", auth.workspaceId, id];
  const meta = useQuery({
    queryKey: [...scope, "meta"],
    queryFn: ({ signal }) => api.get(id, signal),
    refetchInterval: query => query.state.status === "error" ? false : 3000,
  });
  const view =
    meta.data?.definition.views.find((v) => v.id === viewId) ??
    meta.data?.definition.views[0];
  const revision = [meta.data?.version, meta.data?.order_revision ?? 0, search];
  function gridOptions(target: string | undefined, reader = api) {
    return infiniteQueryOptions<
      RecordPage, Error, InfiniteData<RecordPage, RecordPageParam>, readonly unknown[], RecordPageParam
    >({
      queryKey: [...scope, "records", target, ...revision],
      initialPageParam: { cursor: "", offset: 0 },
      queryFn: ({ pageParam, signal }) =>
        reader.records(id, target!, pageParam.cursor, search, undefined, signal),
      getNextPageParam: (last, _pages, previous) =>
        last.next_cursor ? { cursor: last.next_cursor, offset: previous.offset + last.items.length } : undefined,
      maxPages: 10,
      staleTime: VIEW_FRESH_MS,
    });
  }
  function statsOptions(target: string | undefined, reader = api) {
    return {
      queryKey: [...scope, "stats", target, ...revision],
      queryFn: ({ signal }: { signal: AbortSignal }) => reader.stats(id, target!, search, signal),
      staleTime: VIEW_FRESH_MS,
    };
  }
  // 看板和详情共用所在列的记录，无需另取未分组的整页。
  const pages = useInfiniteQuery({
    ...gridOptions(view?.id),
    enabled: view?.kind === "grid",
  });
  // 仅在分页内容变动时重建记录序列，保留分组布局和虚拟行的测量结果。
  const rows = useMemo(() => {
    const byId = new Map<string, Row>();
    for (const page of pages.data?.pages ?? []) {
      for (const row of page.items) byId.set(row.id, row);
    }
    return Array.from(byId.values());
  }, [pages.data]);
  const stats = useQuery({ ...statsOptions(view?.id), enabled: Boolean(view) });

  function prefetchView(target: View) {
    const sheet = meta.data;
    if (!sheet || target.id === view?.id || auth.canNotify?.() === false) return;
    if (client.getQueryData(statsOptions(target.id).queryKey) !== undefined) return;
    const background = sheetAPI({ ...auth, feedback: { error: false } });
    const silent = { silent: true };
    void client.prefetchQuery({ ...statsOptions(target.id, background), meta: silent });
    if (target.kind === "grid") {
      void client.prefetchInfiniteQuery({ ...gridOptions(target.id, background), meta: silent });
      return;
    }
    const field = sheet.definition.fields.find(item => item.id === target.group_field_id);
    if (!field) return;
    // 只预取首屏附近的分组，列很多时仍由可见性观察器按需加载。
    for (const group of [...field.options.slice(0, 2).map(option => option.id), ""]) {
      void client.prefetchQuery({
        ...boardColumnQuery(background, auth.workspaceId, sheet, target.id, search, group, ""),
        meta: silent,
      });
    }
  }

  const forms = useQuery({
    queryKey: [...scope, "forms"],
    enabled: releaseFeatures.sheetForms,
    queryFn: ({ signal }) => api.forms(id, signal),
  });
  const [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const [confirmedRows, setConfirmedRows] = useState<Row[]>([]);
  const [discardVersion, setDiscardVersion] = useState(0);
  const request = useRef<Changes | null>(null);
  const userID = useStore(authStore, (state) => state.user?.id);
  const draftKey = `orbis.sheet-draft:${userID}:${auth.workspaceId}:${id}`;
  const alive = useRef(true);
  const reportedDraftFailure = useRef<string | null>(null);
  useEffect(() => {
    alive.current = true;
    try {
      const saved = sessionStorage.getItem(draftKey);
      if (saved) {
        request.current = JSON.parse(saved);
        setError("发现尚未确认的修改，请重试保存。");
      }
      reportedDraftFailure.current = null;
    } catch {
      if (reportedDraftFailure.current !== draftKey) reportError("无法读取本机草稿。");
      reportedDraftFailure.current = draftKey;
      setError("无法读取本机草稿。");
    }
    return () => {
      alive.current = false;
    };
  }, [draftKey]);
  const lock = useRef(false);
  const refresh = useCallback(async () => {
    await client.invalidateQueries({ queryKey: scope });
  }, [client, auth.workspaceId, id]);
  const schemaVersion = meta.data?.schema_version;
  const change = useCallback(async (patches?: Patch[]) => {
    if (lock.current) throw new Error("正在保存，请稍候");
    if (patches && !request.current) {
      const pending = sessionStorage.getItem(draftKey);
      if (pending) request.current = JSON.parse(pending);
    }
    if (patches && request.current) throw new Error("请先处理尚未确认的修改");
    if (patches)
      request.current = {
        operation_id: newUUID(),
        schema_version: schemaVersion!,
        records: patches,
      };
    if (!request.current) return;
    // Persist the exact request before sending so a lost acknowledgement can be retried.
    const attempted = request.current;
    const encoded = JSON.stringify(attempted);
    sessionStorage.setItem(draftKey, encoded);
    lock.current = true;
    setBusy(true);
    setError("");
    try {
      const result = await api.change(id, attempted);
      acknowledgeCellDraft(`${draftKey}:cell`, result.records);
      if (alive.current) setConfirmedRows(result.records);
      request.current = null;
      if (sessionStorage.getItem(draftKey) === encoded)
        sessionStorage.removeItem(draftKey);
      if (alive.current) await refresh();
      return result;
    } catch (e) {
      if (alive.current) setError(e instanceof Error ? e.message : "保存失败");
      throw e;
    } finally {
      lock.current = false;
      if (alive.current) setBusy(false);
    }
  }, [id, draftKey, api, refresh, schemaVersion]);
  async function update(next: Sheet) {
    if (lock.current || request.current) throw new Error("请先完成记录保存");
    lock.current = true;
    setBusy(true);
    setError("");
    try {
      const saved = await api.update(next);
      if (alive.current) {
        client.setQueryData([...scope, "meta"], saved);
        await client.invalidateQueries({
          queryKey: ["sheet-directory", auth.workspaceId],
        });
        await refresh();
        await client.invalidateQueries({ queryKey: ["note-tree"] });
        await client.invalidateQueries({
          queryKey: ["note", saved.document_id],
        });
      }
      return saved;
    } catch (e) {
      if (alive.current) setError(e instanceof Error ? e.message : "保存失败");
      throw e;
    } finally {
      lock.current = false;
      if (alive.current) setBusy(false);
    }
  }
  useEffect(() => {
    if (
      meta.data?.data_revision !== undefined &&
      !lock.current &&
      !request.current
    ) {
      void client.invalidateQueries({ queryKey: [...scope, "records"] });
      void client.invalidateQueries({ queryKey: [...scope, "stats"] });
      void client.invalidateQueries({ queryKey: [...scope, "board"] });
    }
  }, [meta.data?.data_revision]);
  function discard() {
    if (
      request.current &&
      sessionStorage.getItem(draftKey) === JSON.stringify(request.current)
    )
      sessionStorage.removeItem(draftKey);
    request.current = null;
    sessionStorage.removeItem(`${draftKey}:cell`);
    setDiscardVersion((version) => version + 1);
    setError("");
    void refresh();
  }
  return {
    api,
    auth,
    draftKey,
    search,
    meta,
    view,
    prefetchView,
    pages,
    stats,
    forms,
    confirmedRows,
    discardVersion,
    exportDraft: () =>
      JSON.stringify(
        { operation: request.current, cell: readCellDraft(`${draftKey}:cell`) },
        null,
        2,
      ),
    rowOffset: pages.data?.pageParams[0]?.offset ?? 0,
    rows,
    busy,
    error,
    setError,
    change,
    update,
    refresh,
    discard,
    hasPending: Boolean(request.current),
  };
}
export type SheetController = ReturnType<typeof useSheet>;
