import { useState } from "react";
import { Link, useLocation, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { useStore } from "zustand";
import { z } from "zod";
import { Button } from "@orbis/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@orbis/ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@orbis/ui/dropdown-menu";
import { Archive, ArchiveRestore, MoreHorizontal, Pencil, Plus, Star } from "@orbis/ui/icons";
import { Tooltip, TooltipContent, TooltipTrigger } from "@orbis/ui/tooltip";
import { authStore, getAuthSessionKey } from "../../shared/auth/auth-store";
import { LoadingState } from "../../shared/ui/LoadingState";
import { WorkspaceShell } from "../workspace/WorkspaceShell";
import type { Profile, ProfileAction, ProfileFields } from "./api";
import { BotAvatar } from "./BotAvatar";
import { BotMenu } from "./BotMenu";
import { botPath } from "./paths";
import { BotProfileForm } from "./BotProfileForm";
import { NewTask, TaskThread } from "./TaskThread";
import { useBotData, useBotSave } from "./use-bot-data";

function BotActions({ bot, busy, edit, change }: {
  bot: Profile; busy: boolean; edit: () => void; change: (action: ProfileAction) => void;
}) {
  if (bot.is_archived) return <Button size="sm" variant="secondary" startIcon={<ArchiveRestore />} disabled={busy} onClick={() => change("restore")}>恢复 Bot</Button>;
  return <>
    <Button size="sm" variant="secondary" startIcon={<Plus />} render={<Link to={botPath(bot.id)} />} nativeButton={false}>新任务</Button>
    <DropdownMenu>
      <DropdownMenuTrigger render={<Button variant="ghost" size="icon" aria-label="管理 Bot" disabled={busy} />}><MoreHorizontal /></DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <DropdownMenuItem icon={<Pencil />} onClick={edit}>编辑 Bot</DropdownMenuItem>
        {!bot.is_primary && <DropdownMenuItem icon={<Star />} onClick={() => change("make_primary")}>设为主 Bot</DropdownMenuItem>}
        <DropdownMenuItem icon={<Archive />} onClick={() => change("archive")}>归档 Bot</DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  </>;
}

function Unavailable({ onRetry }: { onRetry: () => void }) {
  return <div className="m-auto flex flex-wrap items-center justify-center gap-3 p-5 text-sm text-muted-foreground" role="alert">
    暂时无法打开这个 Bot 或任务。
    <Button variant="secondary" onClick={onRetry}>重试</Button>
    <Link className="text-info-foreground" to="/bots">返回我的 Bot</Link>
  </div>;
}

const validID = (value?: string | null) => value && z.string().uuid().safeParse(value).success ? value : undefined;

export function BotsPage() {
  const session = useStore(authStore, getAuthSessionKey);
  const { search } = useLocation();
  return <BotWorkspace key={session + search} />;
}

function BotWorkspace() {
  const navigate = useNavigate();
  const { botId } = useParams();
  const [params] = useSearchParams();
  const archived = params.get("archived") === "1";
  const taskId = validID(params.get("task")) ?? null;
  const source = validID(params.get("source"));
  const data = useBotData(validID(botId), taskId, archived);
  const { selected, roster, direct, brief } = data;
  const [editing, setEditing] = useState<Profile | "new" | null>(null);
  const { save, busy } = useBotSave();
  const first = roster.isSuccess && !botId && !archived && data.profiles.length === 0;
  const invalid = (botId && !validID(botId)) || (params.has("task") && (!taskId || !botId));

  function saveProfile(fields: ProfileFields) {
    const initial = editing && editing !== "new" ? editing : null;
    save(initial ? { type: "edit", bot: initial, fields } : { type: "create", fields }, receipt => {
      setEditing(null);
      if (!initial) navigate(botPath(receipt.bot_id, null, false, source));
    });
  }
  function change(action: ProfileAction) {
    if (!selected) return;
    save({ type: "profile", bot: selected, action }, () => {
      if (action === "archive") navigate("/bots", { replace: true });
      if (action === "restore") navigate(botPath(selected.id), { replace: true });
    });
  }
  const sidebar = {
    title: <h2>{archived ? "已归档" : "我的 Bot"}</h2>,
    actions: !first && <Tooltip>
      <TooltipTrigger render={<Button aria-label="新建 Bot" size="icon-sm" variant="bright" disabled={busy} onClick={() => setEditing("new")}><Plus /></Button>} />
      <TooltipContent>新建 Bot</TooltipContent>
    </Tooltip>,
    content: <BotMenu source={source} data={data} archived={archived} taskId={taskId} />,
  };
  function content() {
    if (invalid || roster.isError || (botId && !selected && direct.isError)) {
      return <Unavailable onRetry={() => void (roster.isError ? roster.refetch() : botId && validID(botId) ? direct.refetch() : navigate("/bots"))} />;
    }
    if (first) return <div className="flex min-h-0 flex-1 flex-col overflow-auto">
      <div className="mx-auto my-auto w-full max-w-lg px-6 py-8 sm:pb-[10vh]">
        <BotProfileForm first busy={busy} onSave={saveProfile} />
      </div>
    </div>;
    if (!selected && archived && !botId && roster.isSuccess) return <div className="m-auto flex flex-col items-center gap-4">
      <Archive className="size-9 text-muted-foreground" /><h1 className="text-lg font-medium">暂无归档的 Bot</h1>
      <Link to="/bots" className="text-sm text-info-foreground">返回我的 Bot</Link>
    </div>;
    if (!selected || (taskId && brief.isPending)) return <div className="m-auto"><LoadingState label={taskId ? "正在打开任务…" : "正在读取 Bot…"} compact delayMs={150} /></div>;
    if (taskId) {
      if (brief.isError || !brief.data) return <Unavailable onRetry={() => void brief.refetch()} />;
      return <TaskThread key={taskId} bot={selected} brief={brief.data} busy={busy} save={save} />;
    }
    return <NewTask key={selected.id} bot={selected} busy={busy} save={save} source={source} onSaved={id => navigate(botPath(selected.id, id))} />;
  }

  return <WorkspaceShell contentLayout="document" sidebar={sidebar}
    sectionTitle={selected && <span className="flex min-w-0 items-center gap-2">
      <BotAvatar avatar={selected.avatar} className="size-7" />
      <span className="truncate text-sm font-semibold text-foreground">{selected.name}</span>
      {selected.is_primary && <Star aria-label="主 Bot" className="size-3.5 shrink-0 fill-current text-info-foreground" />}
    </span>}
    toolbar={selected && !invalid && <BotActions bot={selected} busy={busy} edit={() => setEditing(selected)} change={change} />}>
    {content()}
    {editing && <Dialog open onOpenChange={open => { if (!open && !busy) setEditing(null); }}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto p-6 sm:max-w-lg">
        <DialogHeader><DialogTitle>{editing === "new" ? "新建 Bot" : "编辑 Bot"}</DialogTitle></DialogHeader>
        <BotProfileForm busy={busy} initial={editing === "new" ? undefined : editing} onSave={saveProfile} />
      </DialogContent>
    </Dialog>}
  </WorkspaceShell>;
}
