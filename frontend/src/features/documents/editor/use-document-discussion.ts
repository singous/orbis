import { useContext, useEffect, useRef, useState, type RefObject } from "react";
import { DocumentAccessContext } from "../../../shared/auth/use-auth-request";
import { showToast } from "../../../shared/ui/Toast";
import { releaseFeatures } from "../../../shared/release-features";
import type { CommentAnchor, DiscussionTarget, DocumentComment } from "../../collaboration/schemas";
import type { EditorContentHandle } from "./editor-content-handle";

export function useDocumentDiscussion(noteId: string, linkedComment: string | null, editor: RefObject<EditorContentHandle | null>, busy: boolean) {
  const invited = useContext(DocumentAccessContext);
  const linked = Boolean(linkedComment && releaseFeatures.documentCollaboration);
  const [isOpen, setOpen] = useState(linked);
  const [mounted, setMounted] = useState(linked);
  const [session, setSession] = useState(0);
  const [target, setTarget] = useState<DiscussionTarget>();
  const triggerRef = useRef<HTMLButtonElement>(null);
  const commentButton = useRef<HTMLButtonElement>(null);
  const railRef = useRef<HTMLElement>(null);
  const finalFocus = useRef<HTMLElement | null>(null);

  useEffect(() => {
    setOpen(linked);
    setMounted(linked);
    setTarget(undefined);
    finalFocus.current = triggerRef.current;
  }, [noteId, linkedComment, linked]);

  function hasUnsentComment() {
    const draft = Array.from(railRef.current?.querySelectorAll("textarea") ?? []).find(field => field.value.trim());
    if (draft) {
      draft.focus();
      showToast({ title: "请先发表或取消正在编辑的评论" });
      return true;
    }
    return false;
  }

  function open(next?: DiscussionTarget) {
    if (hasUnsentComment()) return;
    finalFocus.current = triggerRef.current;
    setTarget(next);
    setMounted(!next);
    setSession(value => value + 1);
    setOpen(true);
  }

  async function locate(anchor: CommentAnchor) {
    const handle = editor.current;
    const element = await handle?.revealComment?.(anchor);
    if (handle !== editor.current || !element) return false;
    finalFocus.current = element;
    setOpen(false);
    if (target) requestAnimationFrame(() => element.focus({ preventScroll: true }));
    return true;
  }

  function closeRail() {
    setOpen(false);
    commentButton.current?.focus({ preventScroll: true });
  }

  function toggleComments() {
    if (!isOpen || !target) open({ comments: [] });
    else if (!hasUnsentComment()) closeRail();
  }

  const selection = releaseFeatures.documentCollaboration
    ? { canComment: !busy && invited?.role !== "viewer", panelOpen: isOpen, active: isOpen ? target : undefined, onDiscuss: open }
    : undefined;

  return {
    triggerRef, isOpen: isOpen && !target, mounted, open, session, selection,
    commentToggle: selection ? { ref: commentButton, onClick: toggleComments } : undefined,
    rail: isOpen && target && selection ? {
      noteId, target, railRef, canComment: selection.canComment, onLocate: locate,
      onCreated: (comment: DocumentComment) => setTarget(current => current === target ? { comments: [comment] } : current),
      onClose: closeRail,
    } : undefined,
    panel: { open: isOpen, finalFocus, onClose: () => { if (!busy) setOpen(false); }, onLocate: locate },
  };
}
