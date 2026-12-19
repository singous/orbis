import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useRef } from "react";
import { useStore } from "zustand";
import { ApiError } from "../../shared/api/api-client";
import { reportError } from "../../shared/api/request-feedback";
import { authStore, getAuthSessionKey } from "../../shared/auth/auth-store";
import { useAuthRequest } from "../../shared/auth/use-auth-request";
import { newUUID } from "../../shared/ids";
import { activeRun, command, getBot, getBrief, getRoster, getTasks, submit, type Change, type Receipt } from "./api";

function next({ pagination: p }: { pagination: { page: number; page_size: number; total: number } }) {
  return p.page * p.page_size < p.total ? p.page + 1 : undefined;
}

export function useBotData(botId: string | undefined, taskId: string | null, archived: boolean) {
  const auth = useAuthRequest();
  const session = useStore(authStore, getAuthSessionKey);
  const prefix = ["bots", session];
  const roster = useInfiniteQuery({
    queryKey: [...prefix, "roster", archived], initialPageParam: 1,
    queryFn: ({ pageParam, signal }) => getRoster(auth, archived, pageParam, signal),
    getNextPageParam: next,
  });
  const profiles = roster.data?.pages.flatMap(page => page.items) ?? [];
  const listed = botId ? profiles.find(p => p.id === botId) : profiles[0];
  const direct = useQuery({
    queryKey: [...prefix, "profile", botId], enabled: Boolean(botId && !listed && roster.isSuccess),
    queryFn: ({ signal }) => getBot(auth, botId!, signal), retry: false,
  });
  const selected = listed ?? (botId && direct.isSuccess ? direct.data : undefined);
  const id = selected?.id;
  const tasks = useInfiniteQuery({
    queryKey: [...prefix, "tasks", id], enabled: Boolean(id), initialPageParam: 1,
    queryFn: ({ pageParam, signal }) => getTasks(auth, id!, pageParam, signal),
    getNextPageParam: next,
    refetchInterval: query => query.state.data?.pages.some(page =>
      page.items.some(task => task.id !== taskId && activeRun(task.run_status))) ? 4000 : false,
  });
  const brief = useQuery({
    queryKey: [...prefix, "brief", id, taskId], enabled: Boolean(id && taskId),
    queryFn: ({ signal }) => getBrief(auth, id!, taskId!, signal), retry: false,
    gcTime: 0, staleTime: 0,
    refetchInterval: query => activeRun(query.state.data?.runs[0]?.status) ? 1500 : false,
  });
  return { roster, profiles, selected, direct, tasks, brief };
}

type SaveOptions = { operationId?: string; onConflict?: () => void; onUncertain?: () => void };
export type BotSave = (input: Change, onSuccess?: (receipt: Receipt) => void, options?: SaveOptions) => void;

export function useBotSave() {
  const auth = useAuthRequest();
  const session = useStore(authStore, getAuthSessionKey);
  const client = useQueryClient();
  const last = useRef<{ fingerprint: string; id: string } | null>(null);
  const pending = useRef(false);
  const refresh = () => client.invalidateQueries({ queryKey: ["bots", session] });
  const mutation = useMutation({
    mutationFn: ({ request, operationId }: { request: ReturnType<typeof command>; operationId?: string }) => {
      const fingerprint = JSON.stringify(request);
      if (last.current?.fingerprint !== fingerprint) last.current = { fingerprint, id: operationId ?? newUUID() };
      return submit(auth, request, last.current.id);
    },
    retry: false,
    onSuccess: () => {
      last.current = null;
      void refresh();
    },
    onError: (error, { request }) => {
      if (auth.canNotify?.() === false) return;
      reportError(error);
      if (request.runTask || (error instanceof ApiError && error.status === 409)) void refresh();
    },
    onSettled: () => { pending.current = false; },
  });
  const save: BotSave = (input, onSuccess, { operationId, onConflict, onUncertain } = {}) => {
    if (pending.current) return;
    const request = command(auth, input);
    pending.current = true;
    mutation.mutate({ request, operationId }, { onError: error => {
      if (auth.canNotify?.() === false) return;
      if (error instanceof ApiError && error.status >= 400 && error.status < 500) onConflict?.();
      else onUncertain?.();
    }, onSuccess: receipt => {
      if (auth.canNotify?.() !== false) onSuccess?.(receipt);
    } });
  };
  return { busy: mutation.isPending, save };
}
