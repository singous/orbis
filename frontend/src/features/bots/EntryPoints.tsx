import { DropdownMenuItem } from "@orbis/ui/dropdown-menu";
import { Link } from "react-router-dom";

/** Monochrome counterpart of the personal Bot avatars for the rail and document menu. */
export function BotMark({ className }: { className?: string }) {
  return <svg aria-hidden="true" className={className} width="18" height="18" viewBox="0 0 24 24" fill="currentColor">
    <path fillRule="evenodd" d="M2 13Q2 6 10 5Q11 2 15 2L14 5Q22 6 22 13V15Q22 21 15 21H9Q2 21 2 15ZM7 11H10V16H7ZM14 11H17V16H14Z" />
  </svg>;
}

/** Only the reference crosses the route boundary, never an editor's private draft. */
export function BotTaskMenuItem({ documentId }: { documentId: string }) {
  return <DropdownMenuItem label="创建 Bot 任务" render={<Link to={`/bots?source=${documentId}`} />}>
    <BotMark /><span>创建 Bot 任务</span>
  </DropdownMenuItem>;
}
