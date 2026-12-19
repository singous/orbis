import { DropdownMenuItem } from "@orbis/ui/dropdown-menu";
import { BotMark } from "../../shared/ui/BotMark";
import { Link } from "react-router-dom";

/** Only the reference crosses the route boundary, never an editor's private draft. */
export function BotTaskMenuItem({ documentId }: { documentId: string }) {
  return <DropdownMenuItem label="创建 Bot 任务" render={<Link to={`/bots?source=${documentId}`} />}>
    <BotMark /><span>创建 Bot 任务</span>
  </DropdownMenuItem>;
}
