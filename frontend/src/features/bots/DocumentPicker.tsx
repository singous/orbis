import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Button } from "@orbis/ui/button";
import { cn } from "@orbis/ui/cn";
import { Check, FileText, X } from "@orbis/ui/icons";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@orbis/ui/dialog";
import { SearchField } from "@orbis/ui/search-field";
import { useAuthRequest } from "../../shared/auth/use-auth-request";
import { LoadingState } from "../../shared/ui/LoadingState";
import { useDocumentIndex, useNotebooks } from "../documents/queries";
import { searchWorkspace } from "../search/api";
import type { Source } from "./api";

type Props = {
  initial: Source[];
  busy: boolean;
  onApply: (sources: Source[]) => void;
  close: () => void;
};

const limit = 5;

export function DocumentPicker({ initial, busy, onApply, close }: Props) {
  const auth = useAuthRequest();
  const [selection, setSelection] = useState<Source[]>(initial);
  const [input, setInput] = useState("");
  const [query, setQuery] = useState("");
  const [page, setPage] = useState(1);
  useEffect(() => {
    const handle = window.setTimeout(() => { setQuery(input.trim()); setPage(1); }, 180);
    return () => window.clearTimeout(handle);
  }, [input]);
  const index = useDocumentIndex("active", { page, enabled: !query });
  const notebooks = useNotebooks(undefined, "active", { enabled: !query });
  const search = useQuery({
    queryKey: ["bot-documents", auth.workspaceId, query, page], enabled: Boolean(query),
    queryFn: ({ signal }) => searchWorkspace({ q: query, type: "document", status: "active", page }, auth, signal),
  });
  const results = query ? search : index;
  const entries = query
    ? search.data?.items.map(item => ({ id: item.id, title: item.title, location: item.location }))
    : index.data?.items.map(item => ({ id: item.id, title: item.title, location: notebooks.data?.items.find(book => book.id === item.notebook_id)?.title }));
  const pending = query !== input.trim() || results.isLoading;
  const pagination = results.data?.pagination;
  const hasNext = pagination && pagination.total > page * pagination.page_size;
  function toggle({ id, title }: Source) {
    setSelection(old => old.some(s => s.id === id) ? old.filter(s => s.id !== id) : old.length < limit ? [...old, { id, title }] : old);
  }

  return <Dialog open onOpenChange={open => { if (!open && !busy) close(); }}>
    <DialogContent className="max-h-[90dvh] gap-3 overflow-auto p-5 sm:max-w-lg">
      <DialogHeader><DialogTitle>参考文档</DialogTitle></DialogHeader>
      <SearchField autoFocus aria-label="搜索参考文档" placeholder="搜索文档名称或正文" maxLength={200} value={input} onValueChange={setInput} />
      {selection.length > 0 && <div className="flex flex-wrap gap-1.5">
        {selection.map(s => <Button type="button" key={s.id} variant="secondary" size="sm" className="max-w-full text-info-foreground" disabled={busy}
          aria-label={`移除 ${s.title}`} onClick={() => toggle(s)}><span className="truncate">{s.title}</span><X /></Button>)}
      </div>}
      <section aria-label="可选文档" className="min-h-44">
        <div className="mb-2 text-xs text-muted-foreground">{query ? "搜索结果" : "最近编辑"}</div>
        <div className="flex h-[min(36dvh,320px)] flex-col gap-0.5 overflow-y-auto overscroll-contain">
          {pending ? <LoadingState label="正在读取文档…" compact /> : results.isError ?
            <Button variant="ghost" onClick={() => void results.refetch()}>加载失败，点击重试</Button> :
            !entries?.length ? <p className="m-auto text-sm text-muted-foreground">{query ? "没有匹配的文档" : "暂无文档"}</p> :
            entries.map(item => {
              const chosen = selection.some(s => s.id === item.id);
              return <Button key={item.id} type="button" variant="ghost" aria-pressed={chosen} disabled={busy || (!chosen && selection.length === limit)}
                className={cn("h-auto min-h-12 w-full justify-start py-1.5 text-start", chosen && "bg-accent text-info-foreground")}
                onClick={() => toggle(item)}>
                <FileText /><span className="grid min-w-0 gap-0.5"><span className="truncate">{item.title}</span>
                {item.location && <span className="truncate text-xs font-normal text-muted-foreground">{item.location}</span>}</span>
                {chosen && <Check className="ms-auto" />}
              </Button>;
            })}
        </div>
      </section>
      <div className="flex flex-wrap items-center gap-2">
        <span className="me-auto text-xs text-muted-foreground">已选 {selection.length} / {limit}</span>
        {(page > 1 || hasNext) && <>
          <Button variant="ghost" size="sm" disabled={pending || page === 1} onClick={() => setPage(page - 1)}>上一页</Button>
          <Button variant="ghost" size="sm" disabled={pending || !hasNext} onClick={() => setPage(page + 1)}>下一页</Button>
        </>}
        <Button type="button" disabled={busy} onClick={() => onApply(selection)}>确认选择</Button>
      </div>
    </DialogContent>
  </Dialog>;
}
