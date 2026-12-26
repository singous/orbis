import { Button } from "@orbis/ui/button";
import { ButtonGroup } from "@orbis/ui/button-group";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@orbis/ui/dropdown-menu";
import { Archive, MessageSquare, MoreHorizontal } from "@orbis/ui/icons";
import type { Note } from "../../../shared/api/schemas";
import { releaseFeatures } from "../../../shared/release-features";
import { ShareButton } from "../../sharing/ShareButton";
import type { useDocumentDiscussion } from "./use-document-discussion";

type DocumentToolsProps = {
  note?: Note;
  title: string;
  discussion: Pick<ReturnType<typeof useDocumentDiscussion>, "triggerRef" | "isOpen" | "open">;
  discussionDisabled: boolean;
  archiveDisabled: boolean;
  canUseWorkspaceActions: boolean;
  onArchive: () => void;
};

export function DocumentTools({
  note, title, discussion, discussionDisabled, archiveDisabled, canUseWorkspaceActions, onArchive,
}: DocumentToolsProps) {
  const canShare = releaseFeatures.documentSharing && note && (canUseWorkspaceActions || note.collaborator_access?.view);
  if (!canShare && !releaseFeatures.documentCollaboration && !canUseWorkspaceActions) return null;

  return (
    <ButtonGroup variant="joined" aria-label="文档操作">
      {canShare && (
        <ShareButton compactOnMobile collaborators={note.collaborator_access?.view} publicSharing={canUseWorkspaceActions}
          notebookId={note.notebook_id!} noteId={note.id} title={title || note.title} />
      )}
      {releaseFeatures.documentCollaboration && (
        <Button ref={discussion.triggerRef} type="button" size="icon" variant="ghost"
          title="评论与历史" aria-label="评论与历史" aria-haspopup="dialog" aria-expanded={discussion.isOpen}
          disabled={discussionDisabled} onClick={() => discussion.open()}>
          <MessageSquare aria-hidden="true" />
        </Button>
      )}
      {canUseWorkspaceActions && (
        <DropdownMenu>
          <DropdownMenuTrigger disabled={archiveDisabled} render={
            <Button type="button" aria-label="更多文档操作" title="更多文档操作" variant="ghost" size="icon">
              <MoreHorizontal aria-hidden="true" />
            </Button>
          } />
          <DropdownMenuContent size="sm" align="end" className="document-actions-popover" sideOffset={6} aria-label="文档操作">
            <DropdownMenuItem label="归档文档" disabled={archiveDisabled} onClick={onArchive}>
              <Archive aria-hidden="true" size={16} /><span>归档文档</span>
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      )}
    </ButtonGroup>
  );
}
