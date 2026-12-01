import { useContext, useEffect, useRef, useState, type RefObject } from "react";
import { DocumentAccessContext } from "../../../shared/auth/use-auth-request";
import { releaseFeatures } from "../../../shared/release-features";
import type { CommentAnchor, DiscussionTarget } from "../../collaboration/schemas";
import type { EditorContentHandle } from "./editor-content-handle";

export function useDocumentDiscussion(noteId: string, linkedComment: string | null, editor: RefObject<EditorContentHandle | null>, busy: boolean) {
  const invited = useContext(DocumentAccessContext);
  const linked = Boolean(linkedComment && releaseFeatures.documentCollaboration);
  const [isOpen, setOpen] = useState(linked);
  const [mounted, setMounted] = useState(linked);
  const [session, setSession] = useState(0);
  const [target, setTarget] = useState<DiscussionTarget>();
  const triggerRef = useRef<HTMLButtonElement>(null);
  const finalFocus = useRef<HTMLElement | null>(null);

  useEffect(() => {
    setOpen(linked);
    setMounted(linked);
    setTarget(undefined);
    finalFocus.current = triggerRef.current;
  }, [noteId, linkedComment, linked]);

  function open(next?: DiscussionTarget) {
    finalFocus.current = triggerRef.current;
    setTarget(next);
    setMounted(true);
    setSession(value => value + 1);
    setOpen(true);
  }

  async function locate(anchor: CommentAnchor) {
    const handle = editor.current;
    const element = await handle?.revealComment?.(anchor);
    if (handle !== editor.current || !element) return false;
    finalFocus.current = element;
    setOpen(false);
    return true;
  }

  const selection = releaseFeatures.documentCollaboration
    ? { canComment: !busy && invited?.role !== "viewer", panelOpen: isOpen, onDiscuss: open }
    : undefined;

  return {
    triggerRef, isOpen, mounted, open, session, selection,
    panel: { open: isOpen, target, finalFocus, onClose: () => { if (!busy) setOpen(false); }, onLocate: locate },
  };
}
