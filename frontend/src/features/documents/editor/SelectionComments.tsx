import type { Editor, EditorEvents } from "@tiptap/core";
import { useEffect, useRef, useState } from "react";
import { Button } from "@orbis/ui/button";
import { Popover, PopoverContent } from "@orbis/ui/popover";
import { MessageSquare } from "../../../shared/ui/icons";
import { reportError } from "../../../shared/api/request-feedback";
import { useOpenAnchoredComments } from "../../collaboration/queries";
import type { DiscussionTarget, DocumentComment } from "../../collaboration/schemas";
import { captureCommentAnchor } from "./comment-anchors";
import { commentHighlightPlugin, refreshCommentHighlights } from "./comment-highlights";

const emptyComments: DocumentComment[] = [];

type Props = {
  editor: Editor;
  noteId: string;
  canComment: boolean;
  panelOpen: boolean;
  onDiscuss: (target: DiscussionTarget) => void;
};

function selectedRange(root: HTMLElement) {
  const native = root.ownerDocument.getSelection();
  if (!native?.rangeCount || native.isCollapsed) return null;
  const range = native.getRangeAt(0);
  return root.contains(range.startContainer) && root.contains(range.endContainer) ? range : null;
}

function discussRange(editor: Editor, range: Range, open: Props["onDiscuss"]) {
  try {
    const from = editor.view.posAtDOM(range.startContainer, range.startOffset);
    const to = editor.view.posAtDOM(range.endContainer, range.endOffset);
    open({ anchor: captureCommentAnchor(editor.state.doc, from, to) });
  } catch (error) { reportError(error); }
}

export function SelectionComments({ editor, noteId, canComment, panelOpen, onDiscuss }: Props) {
  const { data: comments = emptyComments } = useOpenAnchoredComments(noteId);
  const [selection, setSelection] = useState<Range | null>(null);
  const latest = useRef({ comments, onDiscuss });
  latest.current = { comments, onDiscuss };

  useEffect(() => {
    const plugin = commentHighlightPlugin(ids => {
      const comments = latest.current.comments.filter(item => ids.has(item.id));
      if (comments.length) latest.current.onDiscuss({ comments });
    });
    editor.registerPlugin(plugin);
    return () => { if (!editor.isDestroyed) editor.unregisterPlugin(plugin.spec.key!); };
  }, [editor]);

  useEffect(() => {
    const refresh = () => refreshCommentHighlights(editor, comments);
    refresh();
    if (!comments.length) return;
    // Map marks immediately while typing and recheck their quotes after a pause.
    let timer: ReturnType<typeof setTimeout>;
    const edited = ({ transaction }: EditorEvents["transaction"]) => {
      if (!transaction.docChanged) return;
      clearTimeout(timer);
      timer = setTimeout(refresh, 200);
    };
    editor.on("transaction", edited);
    return () => { clearTimeout(timer); editor.off("transaction", edited); };
  }, [editor, comments]);

  useEffect(() => {
    if (panelOpen || !canComment) { setSelection(null); return; }
    const root = editor.view.dom;
    // A read-only editor also exposes native selections, without moving its PM caret.
    function readSelection() {
      setSelection(selectedRange(root)?.cloneRange() ?? null);
    }
    function keyboardShortcut(event: KeyboardEvent) {
      if (!(event.metaKey || event.ctrlKey) || !event.altKey || event.code !== "KeyM" || event.isComposing) return;
      const range = selectedRange(root);
      if (!range) return;
      event.preventDefault();
      discussRange(editor, range, latest.current.onDiscuss);
    }
    root.ownerDocument.addEventListener("selectionchange", readSelection);
    root.addEventListener("keydown", keyboardShortcut);
    return () => {
      root.ownerDocument.removeEventListener("selectionchange", readSelection);
      root.removeEventListener("keydown", keyboardShortcut);
    };
  }, [editor, canComment, panelOpen]);

  if (!canComment || panelOpen || !selection) return null;
  return <Popover open onOpenChange={open => { if (!open) setSelection(null); }}>
    <PopoverContent anchor={selection} side="top" size="xs" className="w-auto p-0.5"
      initialFocus={false} finalFocus={false} aria-label="选区操作">
      <Button type="button" size="sm" variant="ghost" onMouseDown={event => event.preventDefault()} aria-keyshortcuts="Control+Alt+M Meta+Alt+M"
        onClick={() => discussRange(editor, selection, onDiscuss)}>
        <MessageSquare size={15} aria-hidden="true" />划词评论
      </Button>
    </PopoverContent>
  </Popover>;
}
