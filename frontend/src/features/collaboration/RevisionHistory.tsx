import { useState } from "react";
import { useInfiniteQuery } from "@tanstack/react-query";
import { z } from "zod";
import { Button } from "@orbis/ui/button";
import { apiRequest, workspacePath } from "../../shared/api/api-client";
import { authRequestOptions, useAuthRequest } from "../../shared/auth/use-auth-request";
import { RevisionContent } from "./RevisionContent";
import { useRevision } from "./queries";
import { revisionSummarySchema } from "./schemas";

const historySchema = z.object({
  items: z.array(revisionSummarySchema),
  total: z.number(),
  after_revision: z.number(),
  through_revision: z.number(),
  next_before: z.number().nullable(),
});
const comparisonSchema = z.object({
  before_title: z.string(),
  after_title: z.string(),
  items: z.array(
    z.object({
      block_id: z.string(),
      change: z.enum(["added", "removed", "modified", "moved"]),
      content_changed: z.boolean(),
      position_changed: z.boolean(),
      before_text: z.string().nullable(),
      after_text: z.string().nullable(),
    }),
  ),
  next_after: z.string().nullable(),
});
const time = new Intl.DateTimeFormat("zh-CN", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Shanghai" });
const labels = { added: "新增", removed: "删除", modified: "修改", moved: "移动" };

function RevisionSnapshot({ noteId, revision, label }: { noteId: string; revision: number; label: string }) {
  const query = useRevision(noteId, String(revision));
  return (
    <section className="min-w-0" aria-label={label}>
      <h5 className="text-sm font-semibold">{label}</h5>
      {query.data ? (
        <RevisionContent noteId={noteId} version={revision} blocks={query.data.blocks} />
      ) : query.isError ? (
        <Button variant="secondary" onClick={() => void query.refetch()}>
          重试读取正文
        </Button>
      ) : (
        <p>正在读取正文…</p>
      )}
    </section>
  );
}

function RevisionChanges({ noteId, revision }: { noteId: string; revision: number }) {
  const auth = useAuthRequest();
  const query = useInfiniteQuery({
    queryKey: ["document-revision-changes", noteId, revision],
    initialPageParam: null as string | null,
    queryFn: async ({ pageParam, signal }) =>
      comparisonSchema.parse(
        await apiRequest(
          workspacePath(
            auth,
            `/documents/${noteId}/revisions/${revision}/compare?page_size=20${pageParam ? `&after_block_id=${pageParam}` : ""}`,
          ),
          { ...authRequestOptions(auth), signal },
        ),
      ),
    getNextPageParam: (page) => page.next_after ?? undefined,
  });
  const first = query.data?.pages[0];
  const [full, setFull] = useState(false);
  return (
    <section className="grid gap-3 border-l border-border pl-3" aria-label={`修订 ${revision} 的改动`}>
      {query.isPending ? <p>正在读取改动…</p> : null}
      {query.isError ? (
        <Button variant="secondary" onClick={() => void query.refetch()}>
          重试读取改动
        </Button>
      ) : null}
      {first && first.before_title !== first.after_title ? (
        <p>
          标题由“{first.before_title}”改为“{first.after_title}”
        </p>
      ) : null}
      {query.data?.pages
        .flatMap((page) => page.items)
        .map((item) => (
          <article key={item.block_id} className="grid gap-2 rounded border p-3 text-sm">
            <strong>{labels[item.change]}</strong>
            {item.content_changed ? (
              <>
                <p className="whitespace-pre-wrap break-words">
                  <span className="text-muted-foreground">修改前　</span>
                  {item.before_text || "（无文本）"}
                </p>
                <p className="whitespace-pre-wrap break-words">
                  <span className="text-muted-foreground">修改后　</span>
                  {item.after_text || "（无文本）"}
                </p>
                {item.before_text === item.after_text ? <p>两侧的文本摘要相同，可展开查看完整正文。</p> : null}
              </>
            ) : (
              <p>段落位置或层级发生变化。</p>
            )}
          </article>
        ))}
      {first && !first.items.length && first.before_title === first.after_title ? <p>此记录的可见正文相同。</p> : null}
      {query.hasNextPage ? (
        <Button variant="secondary" disabled={query.isFetchingNextPage} onClick={() => void query.fetchNextPage()}>
          加载更多改动
        </Button>
      ) : null}
      {first ? (
        <Button variant="secondary" aria-expanded={full} onClick={() => setFull(!full)}>
          {full ? "收起完整正文" : "查看提交前后完整正文"}
        </Button>
      ) : null}
      {full && revision > 1 ? <RevisionSnapshot noteId={noteId} revision={revision - 1} label="提交前正文" /> : null}
      {full ? <RevisionSnapshot noteId={noteId} revision={revision} label="提交后正文" /> : null}
    </section>
  );
}

export function RevisionHistory({ noteId, versionId, fromId }: { noteId: string; versionId: string; fromId?: string }) {
  const auth = useAuthRequest();
  const [selected, setSelected] = useState<number | null>(null);
  const query = useInfiniteQuery({
    queryKey: ["document-version-revisions", noteId, versionId, fromId],
    initialPageParam: null as number | null,
    queryFn: async ({ pageParam, signal }) =>
      historySchema.parse(
        await apiRequest(
          workspacePath(
            auth,
            `/documents/${noteId}/versions/${versionId}/revisions?page_size=20${pageParam ? `&before_revision=${pageParam}` : ""}${fromId ? `&from_id=${fromId}` : ""}`,
          ),
          { ...authRequestOptions(auth), signal },
        ),
      ),
    getNextPageParam: (page) => page.next_before ?? undefined,
  });
  const first = query.data?.pages[0];
  return (
    <section aria-label="版本修改记录" className="grid gap-3">
      <h4 className="text-sm font-semibold">修改记录{first ? `（${first.total} 条）` : ""}</h4>
      {first ? (
        <p className="text-xs text-muted-foreground">
          {first.after_revision
            ? `从修订 ${first.after_revision} 到 ${first.through_revision}`
            : `创建文档至修订 ${first.through_revision}`}
          。
        </p>
      ) : null}
      {query.isPending ? <p>正在读取修改记录…</p> : null}
      {query.isError ? (
        <Button variant="secondary" onClick={() => void query.refetch()}>
          重试读取记录
        </Button>
      ) : null}
      {query.data?.pages
        .flatMap((page) => page.items)
        .map((item) => (
          <div key={item.id} className="grid gap-2">
            <Button
              variant="outline"
              className="justify-start whitespace-normal text-left"
              aria-expanded={selected === item.version}
              onClick={() => setSelected(selected === item.version ? null : item.version)}
            >
              {item.author_name || "历史作者"} · {time.format(item.created_at_ms)} · 修订 {item.version}
              {item.restored_from_version ? ` · 恢复自 ${item.restored_from_version}` : ""}
            </Button>
            {selected === item.version ? <RevisionChanges noteId={noteId} revision={item.version} /> : null}
          </div>
        ))}
      {first?.total === 0 ? <p>这两个版本之间没有新的提交。</p> : null}
      {query.hasNextPage ? (
        <Button variant="secondary" disabled={query.isFetchingNextPage} onClick={() => void query.fetchNextPage()}>
          加载更多修改记录
        </Button>
      ) : null}
    </section>
  );
}
