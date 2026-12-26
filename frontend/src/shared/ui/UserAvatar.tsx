import { Avatar, AvatarImage as NativeAvatarImage, AvatarFallback } from "@orbis/ui/avatar";
import { useQuery } from "@tanstack/react-query";
import { useStore } from "zustand";
import type { ComponentProps, CSSProperties } from "react";
import type { User } from "../api/schemas";
import { apiBlobRequest, ApiError, workspacePath } from "../api/api-client";
import { imageDataURL } from "../api/blob";
import { authStore, getAuthSessionKey } from "../auth/auth-store";
import { getAvatar } from "../auth/profile-api";
import { authRequestOptions, useOptionalAuthRequest } from "../auth/use-auth-request";

const IDENTITY_COLORS = ["blue", "mint", "violet", "rose", "amber", "cyan"] as const;
export function identityColor(identity: string): CSSProperties {
  let hash = 0;
  for (const character of identity) hash = (hash * 31 + character.codePointAt(0)!) >>> 0;
  return { "--identity-color": `var(--ob-icon-${IDENTITY_COLORS[hash % IDENTITY_COLORS.length]})` } as CSSProperties;
}
type UserAvatarProps = { user: User | null; size?: ComponentProps<typeof Avatar>["size"]; className?: string };
function AvatarImage({ user, size = "sm", className = "", src }: UserAvatarProps & { src?: string }) {
  const name = user?.display_name || user?.email || "Orbis";
  return <Avatar size={size} className={className}>
    {src ? <NativeAvatarImage src={src} alt={`${name}的头像`} /> : null}
    <AvatarFallback>{Array.from(name)[0]?.toUpperCase() || "O"}</AvatarFallback>
  </Avatar>;
}
function StoredAvatar(props: UserAvatarProps) {
  const auth = useOptionalAuthRequest();
  const state = useStore(authStore);
  const image = useQuery({
    queryKey: ["user-avatar", getAuthSessionKey(state), props.user?.id, props.user?.avatar_asset_id],
    queryFn: () => getAvatar(auth!),
    meta: { silent: true },
    enabled: Boolean(auth && props.user?.id === state.user?.id),
    staleTime: 5 * 60 * 1000,
    retry: false,
  });
  return <AvatarImage {...props} src={image.data?.data_url} />;
}
export function UserAvatar(props: UserAvatarProps) {
  return props.user?.avatar_asset_id ? <StoredAvatar {...props} /> : <AvatarImage {...props} />;
}

// 在线事件只含用户 ID，人员字段还可用头像资源 ID 让缓存随换图失效。
export function WorkspaceMemberImage({ id, asset }: { id: string; asset?: string }) {
  const auth = useOptionalAuthRequest();
  const session = useStore(authStore, getAuthSessionKey);
  const photo = useQuery({
    queryKey: ["workspace-member-avatar", session, auth?.workspaceId, id, asset],
    enabled: Boolean(auth?.workspaceId),
    staleTime: 5 * 60_000,
    retry: false,
    meta: { silent: true },
    queryFn: async ({ signal }) => {
      await Promise.resolve();
      signal.throwIfAborted();
      try {
        const data = await apiBlobRequest(workspacePath(auth!, `/members/${encodeURIComponent(id)}/avatar`),
          { ...authRequestOptions(auth!), signal, feedback: { error: false } });
        return imageDataURL(data);
      } catch (error) {
        if (error instanceof ApiError && (error.status === 404 || error.status === 403)) return null;
        throw error;
      }
    },
  });
  return photo.data ? <NativeAvatarImage src={photo.data} alt="" draggable={false} /> : null;
}
