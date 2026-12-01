import { useEffect, useState } from "react";
import { Button } from "@orbis/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@orbis/ui/popover";
import type { DocumentPresence } from "./collaboration-provider";

export function CollaborationMembers({ members, userId }: { members: DocumentPresence[]; userId: string }) {
  const [following, setFollowing] = useState<string | null>(null);
  const users = new Map<string, DocumentPresence>();
  for (const member of members) {
    if (!users.has(member.user_id) || member.editing) users.set(member.user_id, member);
  }
  const target = following ? users.get(following) : null;
  useEffect(() => {
    if (!following) return;
    if (!target) {
      setFollowing(null);
      return;
    }
    const frame = requestAnimationFrame(() => {
      document
        .querySelector<HTMLElement>(`[data-collaboration-session="${CSS.escape(target.session_id)}"]`)
        ?.scrollIntoView({ block: "nearest", inline: "nearest" });
    });
    return () => cancelAnimationFrame(frame);
  }, [following, target?.session_id, target?.block_id, target?.cursor]);
  if (!users.size) return null;
  return (
    <div aria-label="当前在线协作者">
      <Popover>
        <PopoverTrigger render={<Button type="button" variant="secondary" size="sm" aria-label="查看在线协作者" />}>
          {users.size} 人在线{target ? ` · 跟随${target.user_name}` : ""}
        </PopoverTrigger>
        <PopoverContent aria-label="在线协作者" align="end" className="grid max-h-72 w-64 gap-1 overflow-auto p-2">
          {[...users.values()].map((member) => (
            <div key={member.user_id} className="flex min-w-0 items-center gap-2 px-2 py-1 text-sm">
              <span
                aria-hidden="true"
                className="inline-flex size-7 shrink-0 items-center justify-center rounded-full bg-muted"
              >
                {Array.from(member.user_name)[0]}
              </span>
              <span className="min-w-0 flex-1 truncate">
                {member.user_name}
                {member.user_id === userId ? "（你）" : ""}
                <small className="block text-muted-foreground">{member.editing ? "正在编辑" : "在线"}</small>
              </span>
              {member.user_id !== userId && member.block_id ? (
                <Button
                  type="button"
                  size="xs"
                  variant="ghost"
                  aria-pressed={following === member.user_id}
                  onClick={() => setFollowing(following === member.user_id ? null : member.user_id)}
                >
                  {following === member.user_id ? "停止跟随" : "跟随"}
                </Button>
              ) : null}
            </div>
          ))}
        </PopoverContent>
      </Popover>
    </div>
  );
}
