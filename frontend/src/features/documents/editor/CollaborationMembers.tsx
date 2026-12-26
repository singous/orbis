import { useEffect, useId, useState } from "react";
import { useStore } from "zustand";
import { Avatar, AvatarFallback, AvatarGroup, AvatarGroupCount } from "@orbis/ui/avatar";
import { authStore } from "../../../shared/auth/auth-store";
import { useMediaQuery } from "../../../shared/platform/use-media-query";
import { identityColor, UserAvatar, WorkspaceMemberImage } from "../../../shared/ui/UserAvatar";
import { Button } from "@orbis/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@orbis/ui/popover";
import type { DocumentPresence } from "./collaboration-provider";

function CollaboratorAvatar({ member }: { member: DocumentPresence }) {
  const self = useStore(authStore, state => state.user);
  if (self?.id === member.user_id) return <UserAvatar user={self} size="sm" />;
  return (
    <Avatar size="sm">
      <WorkspaceMemberImage id={member.user_id} />
      <AvatarFallback style={identityColor(member.user_id)}
        className="bg-[color-mix(in_oklab,var(--identity-color)_14%,var(--card))] font-medium text-[color:var(--identity-color)]">
        {Array.from(member.user_name.trim())[0]?.toUpperCase() ?? "?"}
      </AvatarFallback>
    </Avatar>
  );
}

export function CollaborationMembers({ members, userId }: { members: DocumentPresence[]; userId: string }) {
  const countId = useId();
  const limit = useMediaQuery("(max-width: 480px)") ? 1 : 3;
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
  const online = [...users.values()];
  const more = online.length - limit;
  return (
    <div aria-label="当前在线协作者">
      <Popover>
        <PopoverTrigger render={
          <Button type="button" variant="ghost" size="sm" className="h-8 min-w-8 gap-1.5 rounded-full px-1 max-[480px]:px-0"
            aria-label="查看在线协作者" aria-describedby={countId} title={`${users.size} 人在线`} />
        }>
          <span id={countId} className="sr-only">{users.size} 人在线</span>
          <AvatarGroup aria-hidden="true" className="relative items-center after:absolute after:end-0 after:bottom-0 after:size-1.5 after:rounded-full after:bg-(--status-success) after:ring-1 after:ring-background">
            {online.slice(0, limit).map(member => <CollaboratorAvatar key={member.user_id} member={member} />)}
            {more > 0 && <AvatarGroupCount className="text-[11px] font-medium tabular-nums">+{more}</AvatarGroupCount>}
          </AvatarGroup>
          {target && <span className="max-w-24 truncate max-[768px]:sr-only">跟随{target.user_name}</span>}
        </PopoverTrigger>
        <PopoverContent aria-label="在线协作者" align="end" className="grid max-h-72 w-64 gap-1 overflow-auto p-2">
          {online.map(member => (
            <div key={member.user_id} className="flex min-w-0 items-center gap-2 px-2 py-1 text-sm">
              <span aria-hidden="true"><CollaboratorAvatar member={member} /></span>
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
