import { Spinner } from "@orbis/ui/spinner";
import { profileStyles } from "@/shared/ui/workbench-styles";
import { reportError } from "../../shared/api/request-feedback";
import { Textarea } from "@orbis/ui/textarea";
import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { useStore } from "zustand";
import { authStore, getAuthSessionKey } from "../../shared/auth/auth-store";
import { useAuthRequest } from "../../shared/auth/use-auth-request";
import { AVATAR_MIME_TYPES, changeAvatar, getProfile, updateProfile, validateAvatar } from "../../shared/auth/profile-api";
import { Button } from "@orbis/ui/button";
import { Input } from "@orbis/ui/input";
import { UserAvatar } from "../../shared/ui/UserAvatar";
import { PageContainer } from "../../shared/ui/PageContainer";
import { WorkspaceShell } from "../workspace/WorkspaceShell";
import { workspaceRoleLabel } from "../workspace/capabilities";

export function AccountSettingsPage() {
  const user = useStore(authStore, state => state.user);
  const workspace = useStore(authStore, state => state.workspace);
  const auth = useAuthRequest();
  const [name, setName] = useState(user?.display_name || "");
  const [profileBaseVersion,setProfileBaseVersion]=useState(user?.profile_version??null);
  const [bio, setBio] = useState(user?.bio || "");
  const [pending, setPending] = useState(false);
  const bioId = useId();
  const edited = useRef(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const sessionKey = useStore(authStore, getAuthSessionKey);
  useEffect(() => {
    let disposed = false;
    getProfile(auth).then(profile => {
      if (disposed) return;
      authStore.getState().updateUser(profile, sessionKey);
      if (!edited.current) { setName(profile.display_name || ""); setBio(profile.bio || "");setProfileBaseVersion(profile.profile_version); }
    }).catch(() => { /* Existing session data remains available when offline. */ });
    return () => { disposed = true; };
  }, [sessionKey]);

  async function save(event: FormEvent) {
    event.preventDefault();
    if (!user||profileBaseVersion===null) return;
    setPending(true);
    try {
      const saved = await updateProfile(name, bio, profileBaseVersion, auth);
      if (getAuthSessionKey(authStore.getState()) !== sessionKey) return;
      authStore.getState().updateUser(saved, sessionKey);
      setName(saved.display_name || ""); setBio(saved.bio || "");setProfileBaseVersion(saved.profile_version); edited.current = false;

    } catch (error) {
      if (getAuthSessionKey(authStore.getState()) === sessionKey) reportError(error);
    } finally { setPending(false); }
  }
  async function saveAvatar(file: File | null) {
    if (file) {
      const error = validateAvatar(file);
      if (error) { reportError(error); return; }
    }
    setPending(true);
    try {
      const saved = await changeAvatar(file, user!.profile_version, auth);
      if (getAuthSessionKey(authStore.getState()) !== sessionKey) return;
      authStore.getState().updateUser(saved, sessionKey);
      if(profileBaseVersion===user?.profile_version)setProfileBaseVersion(saved.profile_version);

    } catch (error) {
      if (getAuthSessionKey(authStore.getState()) === sessionKey) reportError(error);
    } finally { setPending(false); }
  }
  return <WorkspaceShell>
    <PageContainer title="个人资料" description="管理你的头像和个人信息。">
      <section className={profileStyles.section} aria-label="个人资料">
        <div className="mt-3 mb-[37px] flex items-center gap-[17px]">
          <UserAvatar user={user} size="lg" />
          <div className="min-w-0"><h2 className="m-0 text-base font-medium leading-6">{user?.display_name || "我的账号"}</h2><p className="mt-1.5 text-sm leading-5 wrap-anywhere text-muted-foreground">{user?.email}</p>
            <div className="mt-3 flex flex-wrap gap-2">
              <Button size="sm" disabled={pending} onClick={() => fileInput.current?.click()} variant="default">更换头像</Button>
              {user?.avatar_asset_id ? <Button size="sm" variant="ghost" disabled={pending} onClick={() => void saveAvatar(null)}>移除头像</Button> : null}
            </div>
            <p className="mt-1.5 max-w-[430px] text-xs leading-[18px] wrap-anywhere text-muted-foreground">PNG、JPEG 或 WebP，最大 2 MiB。上传后自动裁剪为方形并保存。</p>
            <input ref={fileInput} type="file" hidden accept={AVATAR_MIME_TYPES.join(",")} aria-label="选择头像图片" onChange={event => { const file = event.target.files?.[0]; event.target.value = ""; if (file) void saveAvatar(file); }} />
          </div>
        </div>
        <form className={profileStyles.form} onSubmit={save}>
          <label className={profileStyles.field}>名称<Input size="lg" className="rounded-lg border-input bg-background" value={name} maxLength={120} disabled={pending} onChange={event => { edited.current = true; setName(event.target.value); }} /></label>
          <div className={profileStyles.field}><label htmlFor={bioId}>个人简介</label><Textarea size="lg" className="min-h-[100px] bg-background dark:bg-background" id={bioId} value={bio} maxLength={500} disabled={pending} onChange={event => { edited.current = true; setBio(event.target.value); }} placeholder="介绍一下自己，或写下你正在关注的事情。" /></div>
          <div className={profileStyles.actions}><Button type="submit" variant="default" size="lg" disabled={pending} focusableWhenDisabled={(pending)} aria-busy={pending || undefined}>{pending ? <Spinner aria-hidden="true" /> : null}{pending ? "保存中…" : "保存资料"}</Button></div>
        </form>
        <dl className={`${profileStyles.settingsList} mt-9`}>
          <div><dt>工作空间</dt><dd>{workspace?.name || "私人工作空间"}</dd></div>
          <div><dt>角色</dt><dd>{workspaceRoleLabel(workspace?.role)}</dd></div>
        </dl>
      </section>
    </PageContainer>
  </WorkspaceShell>;
}
