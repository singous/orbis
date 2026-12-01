import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Button } from "@orbis/ui/button";
import { Input } from "@orbis/ui/input";
import { Combobox } from "@orbis/ui/combobox";
import { Checkbox } from "@orbis/ui/checkbox";
import { ConfirmAction } from "../../shared/ui/ConfirmAction";
import { useAuthRequest, type AuthRequestOptions } from "../../shared/auth/use-auth-request";
import { reportError } from "../../shared/api/request-feedback";
import {
  addCollaborator,
  decideJoinRequest,
  findCollaboratorUsers,
  getCollaborators,
  removeCollaborator,
  saveInvitationLink,
} from "./collaborators-api";

const permissions = [
  { value: "viewer", label: "可查看" },
  { value: "editor", label: "可编辑" },
];

function CollaboratorSearchForm({ noteId, auth, saving, onInvite }: {
  noteId: string;
  auth: AuthRequestOptions;
  saving: boolean;
  onInvite: (userId: string, role: string) => void;
}) {
  const [search, setSearch] = useState("");
  const [role, setRole] = useState("viewer");
  const [searched, setSearched] = useState(false);
  const lookup = useQuery({
    queryKey: ["document-collaborator-users", auth.workspaceId, noteId, search],
    queryFn: ({ signal }) => findCollaboratorUsers(noteId, search, auth, signal),
    enabled: false,
    retry: false,
    gcTime: 0,
  });
  const users = searched && lookup.isSuccess && !lookup.isFetching ? lookup.data : undefined;
  return (
    <form
      className="grid gap-3"
      onSubmit={(event) => {
        event.preventDefault();
        setSearched(true);
        void lookup.refetch();
      }}
    >
      <label className="grid gap-2 text-sm">
        用户名或邮箱
        <Input
          value={search}
          required
          onChange={(event) => {
            setSearch(event.target.value);
            setSearched(false);
          }}
        />
      </label>
      <Combobox
        label="邀请权限"
        value={role}
        items={permissions}
        onValueChange={(value) => {
          if (value) setRole(value);
        }}
      />
      <Button type="submit" variant="secondary" disabled={saving || lookup.isFetching}>
        查找用户
      </Button>
      {users?.length === 0 ? <p>没有找到这个用户。</p> : null}
      {users?.map((user) => (
        <div key={user.id} className="flex items-center justify-between gap-3 text-sm">
          <span>
            {user.name}
            <span className="block text-xs text-muted-foreground">{user.email}</span>
          </span>
          <Button
            aria-label={`添加协作者 ${user.name}`}
            type="button"
            disabled={saving}
            onClick={() => onInvite(user.id, role)}
          >
            添加协作者
          </Button>
        </div>
      ))}
    </form>
  );
}

export function CollaboratorManagement({ noteId }: { noteId: string }) {
  const auth = useAuthRequest();
  const client = useQueryClient();
  const key = ["document-collaborators", auth.workspaceId, noteId];
  const query = useQuery({
    queryKey: key,
    queryFn: () => getCollaborators(noteId, { ...auth, feedback: { error: false } }),
    retry: false,
    refetchInterval: 10_000,
  });
  const [linkRole, setLinkRole] = useState<"viewer" | "editor">("viewer");
  const [approval, setApproval] = useState(false);
  const write = useMutation({
    mutationFn: (action: () => Promise<unknown>) => action(),
    onSuccess: async () => {
      await client.invalidateQueries({ queryKey: key });
    },
    onError: (cause) => {
      reportError(cause);
      void client.invalidateQueries({ queryKey: key });
    },
  });
  const link = query.data?.link;
  if (query.isPending) return <p>正在读取协作者…</p>;
  if (query.isError)
    return (
      <p role="alert">
        作者和工作区管理员可以管理协作者。
        <Button variant="secondary" onClick={() => void query.refetch()}>
          重新读取
        </Button>
      </p>
    );
  if (!query.data.can_manage) return <section aria-label="当前协作者" className="grid gap-2 py-4"><h3 className="font-semibold">协作者（{query.data.members.length}）</h3>{query.data.members.map(member => <p key={member.id}>{member.name} · {member.role === "editor" ? "可编辑" : "可查看"}</p>)}</section>;
  const saveLink = (
    reset: boolean,
    permission = link?.role ?? linkRole,
    requiresApproval = link?.require_approval ?? approval,
  ) =>
    write.mutate(() =>
      saveInvitationLink(
        noteId,
        { role: permission, require_approval: requiresApproval, expected_version: link?.version ?? 0, reset },
        auth,
      ),
    );
  return (
    <div className="grid gap-5 py-4" aria-label="协作者管理">
      <CollaboratorSearchForm
        noteId={noteId}
        auth={auth}
        saving={write.isPending}
        onInvite={(userId, role) => write.mutate(() => addCollaborator(noteId, userId, role, auth))}
      />
      <section className="grid gap-3 border-t pt-4" aria-label="协作邀请链接">
        <h3 className="font-semibold">邀请链接</h3>
        <Combobox
          label="链接邀请权限"
          value={link?.role ?? linkRole}
          items={permissions}
          disabled={write.isPending}
          onValueChange={(value) => {
            if (value !== "viewer" && value !== "editor") return;
            if (link) saveLink(false, value);
            else setLinkRole(value);
          }}
        />
        <label className="flex items-center gap-2 text-sm">
          <Checkbox
            checked={link?.require_approval ?? approval}
            disabled={write.isPending}
            onCheckedChange={(checked) => {
              if (link) saveLink(false, link.role, checked === true);
              else setApproval(checked === true);
            }}
          />
          加入需要审批
        </label>
        {link ? (
          <>
            <Input
              aria-label="协作邀请链接"
              readOnly
              value={new URL(link.path, window.location.origin).href}
              onFocus={(event) => event.currentTarget.select()}
            />
            <Button
              variant="secondary"
              onClick={() =>
                void navigator.clipboard
                  .writeText(new URL(link.path, window.location.origin).href)
                  .catch(() => reportError("复制失败，请选择链接后手动复制。"))
              }
            >
              复制邀请链接
            </Button>

            <ConfirmAction
              title="重置邀请链接"
              description="旧链接和通过旧链接提交的待审批申请将失效。已加入的协作者继续保留访问权限。"
              confirmLabel="重置链接"
              disabled={write.isPending}
              onConfirm={() =>
                saveInvitationLink(
                  noteId,
                  {
                    role: link.role,
                    require_approval: link.require_approval,
                    expected_version: link.version,
                    reset: true,
                  },
                  auth,
                ).then(() => client.invalidateQueries({ queryKey: key }))
              }
            >
              <Button variant="secondary">重置邀请链接</Button>
            </ConfirmAction>
          </>
        ) : (
          <Button disabled={write.isPending} onClick={() => saveLink(false)}>
            创建邀请链接
          </Button>
        )}
      </section>
      <section className="grid gap-3 border-t pt-4" aria-label="当前协作者">
        <h3 className="font-semibold">协作者（{query.data?.members.length ?? 0}）</h3>
        {query.data?.members.map((member) => (
          <div key={member.id} className="flex items-center justify-between gap-2 text-sm">
            <span>
              {member.name}
              <span className="block text-xs text-muted-foreground">
                {member.email} · {member.role === "editor" ? "可编辑" : "可查看"}
              </span>
            </span>
            <ConfirmAction
              title="移除协作者"
              description={`移除 ${member.name} 的这份文档授权。工作区成员已有的权限仍由工作区管理。`}
              confirmLabel="移除"
              disabled={write.isPending}
              onConfirm={() =>
                removeCollaborator(noteId, member.id, auth).then(() => client.invalidateQueries({ queryKey: key }))
              }
            >
              <Button variant="ghost">移除</Button>
            </ConfirmAction>
          </div>
        ))}
        {!query.data?.members.length ? <p className="text-sm text-muted-foreground">还没有添加协作者。</p> : null}
      </section>
      {query.data?.requests.length ? (
        <section className="grid gap-3 border-t pt-4" aria-label="待审批申请">
          <h3 className="font-semibold">待审批（{query.data.requests.length}）</h3>
          {query.data.requests.map((request) => (
            <div key={request.id} className="flex items-center gap-2 text-sm">
              <span className="mr-auto">
                {request.name} · {request.role === "editor" ? "申请编辑" : "申请查看"}
              </span>
              <Button
                disabled={write.isPending}
                onClick={() => write.mutate(() => decideJoinRequest(noteId, request.id, request.version, true, auth))}
              >
                同意
              </Button>
              <Button
                variant="secondary"
                disabled={write.isPending}
                onClick={() => write.mutate(() => decideJoinRequest(noteId, request.id, request.version, false, auth))}
              >
                拒绝
              </Button>
            </div>
          ))}
        </section>
      ) : null}
    </div>
  );
}
