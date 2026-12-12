import { infiniteQueryOptions, useInfiniteQuery } from "@tanstack/react-query";
import type { AuthRequestOptions } from "../../shared/auth/use-auth-request";
import { listQuickNotes, type NoteFilter, type QuickNoteTag } from "./api";

function noteListOptions(auth: AuthRequestOptions, sessionKey: string, filter: NoteFilter) {
  return infiniteQueryOptions({
    queryKey: ["quick-notes", sessionKey, "list", filter],
    queryFn: ({ pageParam, signal }) => listQuickNotes(auth, filter, pageParam, signal),
    initialPageParam: 1,
    getNextPageParam: ({ pagination }) =>
      pagination.page * pagination.page_size < pagination.total ? pagination.page + 1 : undefined,
  });
}

export function useQuickNoteFeed(auth: AuthRequestOptions, sessionKey: string, filter: NoteFilter, tags: QuickNoteTag[]) {
  const notes = useInfiniteQuery(noteListOptions(auth, sessionKey, filter));

  // 旧版服务没有 deleted_count，复用已加载的未筛选页面，不逐页或逐标签发请求。
  const legacy = filter.deleted && tags.some(tag => tag.deleted_count === undefined);
  const unfiltered = useInfiniteQuery({
    ...noteListOptions(auth, sessionKey, { ...filter, q: "", tag: "" }),
    enabled: legacy,
  });
  const loaded = new Map<string, number>();
  if (legacy) {
    for (const page of unfiltered.data?.pages ?? []) {
      for (const note of page.items) {
        for (const id of note.tag_ids) loaded.set(id, (loaded.get(id) ?? 0) + 1);
      }
    }
  }

  const filterTags = filter.deleted ? tags.flatMap(tag => {
    const count = tag.deleted_count ?? loaded.get(tag.id) ?? 0;
    return count > 0 ? [{ ...tag, count }] : [];
  }) : tags;

  return {
    notes,
    filterTags,
    countsPending: legacy && unfiltered.isFetching,
    countsError: legacy && unfiltered.isError,
  };
}
