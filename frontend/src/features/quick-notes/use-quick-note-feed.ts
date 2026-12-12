import { infiniteQueryOptions, useInfiniteQuery, useQuery } from "@tanstack/react-query";
import type { AuthRequestOptions } from "../../shared/auth/use-auth-request";
import { listQuickNotes, type NoteFilter, type QuickNote, type QuickNoteTag } from "./api";

function noteListOptions(auth: AuthRequestOptions, sessionKey: string, filter: NoteFilter) {
  return infiniteQueryOptions({
    queryKey: ["quick-notes", sessionKey, "list", filter],
    queryFn: ({ pageParam, signal }) => listQuickNotes(auth, filter, pageParam, signal),
    initialPageParam: 1,
    getNextPageParam: ({ pagination }) =>
      pagination.page * pagination.page_size < pagination.total ? pagination.page + 1 : undefined,
  });
}

type NotePage = Awaited<ReturnType<typeof listQuickNotes>>;

function addTags(counts: Map<string, number>, notes: QuickNote[]) {
  for (const note of notes) {
    for (const id of note.tag_ids) counts.set(id, (counts.get(id) ?? 0) + 1);
  }
}

// 标签接口只统计正常记录。回收站通常只有一页，直接复用列表即可。
// 跨页时取请求数较少的一种方式，大回收站按标签读分页总数，避免拉取全部正文。
async function countTrashTags(
  auth: AuthRequestOptions, filter: NoteFilter, first: NotePage, tagIds: string[], signal: AbortSignal,
) {
  const counts = new Map<string, number>();
  const pages = Math.ceil(first.pagination.total / first.pagination.page_size);
  if (pages - 1 >= tagIds.length) {
    for (const tag of tagIds) {
      const { pagination } = await listQuickNotes(auth, { ...filter, tag }, 1, signal, 1);
      counts.set(tag, pagination.total);
    }
  } else {
    addTags(counts, first.items);
    for (let page = 2; page <= pages; page++) {
      const result = await listQuickNotes(auth, filter, page, signal);
      if (!result.items.length || result.pagination.page !== page) break;
      addTags(counts, result.items);
    }
  }
  return counts;
}

export function useQuickNoteFeed(auth: AuthRequestOptions, sessionKey: string, filter: NoteFilter, tags: QuickNoteTag[]) {
  const notes = useInfiniteQuery(noteListOptions(auth, sessionKey, filter));
  const trashFilter: NoteFilter = { q: "", tag: "", sort: filter.sort, deleted: true };
  const enabled = filter.deleted && tags.length > 0;
  const trash = useInfiniteQuery({
    ...noteListOptions(auth, sessionKey, trashFilter),
    enabled,
    select: data => data.pages[0],
  });
  const first = trash.data;
  const multiplePages = !!first && first.pagination.total > first.pagination.page_size;
  const tagIds = tags.map(tag => tag.id);
  const totals = useQuery({
    queryKey: ["quick-notes", sessionKey, "trash-tag-counts", filter.sort, tagIds, first?.pagination.total],
    enabled: enabled && multiplePages && !trash.isFetching,
    queryFn: ({ signal }) => countTrashTags(auth, trashFilter, first!, tagIds, signal),
  });

  if (!filter.deleted) return { notes, filterTags: tags };
  const counts = new Map<string, number>();
  if (first && !multiplePages) addTags(counts, first.items);
  const available = multiplePages ? totals.data : counts;
  const filterTags = tags.flatMap(tag => {
    const count = available?.get(tag.id) ?? 0;
    return count ? [{ ...tag, count }] : [];
  });
  return {
    notes, filterTags,
    trashTotal: first?.pagination.total,
    countsPending: enabled && (trash.isFetching || (multiplePages && totals.isPending)),
    countsError: enabled && (trash.isError || (multiplePages && totals.isError)),
  };
}
