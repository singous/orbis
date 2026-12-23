import { useQueryClient } from "@tanstack/react-query";
import { Button } from "@orbis/ui/button";
import { Copy } from "@orbis/ui/icons";
import { useState } from "react";
import { Link } from "react-router-dom";
import { useStore } from "zustand";
import { reportError } from "../../shared/api/request-feedback";
import { authStore, getAuthSessionKey } from "../../shared/auth/auth-store";
import { useAuthRequest } from "../../shared/auth/use-auth-request";
import { showToast } from "../../shared/ui/Toast";
import { getBrief, type Brief, type Run } from "./api";

/** Only server-authorized, numbered document references become links.
 * Model text is inert, including raw HTML and arbitrary URLs. */
function withReferences(text: string, sources: Brief["sources"]) {
  return text.split(/(\[[1-5]\])/g).map((part, index) => {
    if (index % 2 === 0) return part;
    const source = sources[Number(part[1]) - 1];
    if (!source || source.changed) return part;
    return <Link className="focus-ring rounded px-0.5 font-medium text-info-foreground hover:underline" key={index}
      to={`/documents/${source.id}`} title={source.title} aria-label={`查看来源 ${part[1]} ${source.title}`}>{part}</Link>;
  });
}

export function PrivateReply({ run, brief }: { run: Run; brief: Brief }) {
  const auth = useAuthRequest();
  const client = useQueryClient();
  const session = useStore(authStore, getAuthSessionKey);
  const [copying, setCopying] = useState(false);
  const { bot_id: botId, id } = brief.task;

  async function copy() {
    setCopying(true);
    try {
      // Recheck grants before exporting an answer from an open tab.
      const fresh = await client.fetchQuery({
        queryKey: ["bots", session, "brief", botId, id], staleTime: 0, retry: false,
        queryFn: ({ signal }) => getBrief(auth, botId, id, signal),
      });
      if (auth.canNotify?.() === false) return;
      const current = fresh.runs.find(item => item.id === run.id);
      if (current?.hidden || !current?.reply) {
        showToast({ title: "这条回复已不可用", tone: "danger" });
        return;
      }
      await navigator.clipboard.writeText(current.reply);
      showToast({ title: "已复制回复", tone: "success" });
    } catch (error) {
      if (auth.canNotify?.() !== false) reportError(error);
    } finally {
      setCopying(false);
    }
  }

  return <>
    <p className="mt-2 whitespace-pre-wrap text-[15px] leading-7 wrap-anywhere">{withReferences(run.reply, brief.sources)}</p>
    <Button type="button" size="sm" variant="ghost" startIcon={<Copy />} className="mt-1 text-muted-foreground" disabled={copying}
      onClick={() => void copy()}>复制回复</Button>
  </>;
}
