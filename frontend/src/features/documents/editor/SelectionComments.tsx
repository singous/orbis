import type { Editor, EditorEvents } from "@tiptap/core";
import { useEffect, useRef, useState } from "react";
import { Button } from "@orbis/ui/button";
import { Popover, PopoverContent } from "@orbis/ui/popover";
import { Copy, MessageSquare } from "@orbis/ui/icons";
import { showToast } from "../../../shared/ui/Toast";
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
  active?: DiscussionTarget;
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

export function SelectionComments({ editor, noteId, canComment, panelOpen, active, onDiscuss }: Props) {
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

  // 工具栏仅浏览评论列表时没有活动引文，不要为开关侧栏派发编辑器事务。
  const highlight = active && "comments" in active && !active.comments.length ? undefined : active;
  useEffect(() => {
    const refresh = () => refreshCommentHighlights(editor, comments, highlight);
    refresh();
    if (!comments.length && !highlight) return;
    // Map marks immediately while typing and recheck their quotes after a pause.
    let timer: ReturnType<typeof setTimeout>;
    const edited = ({ transaction }: EditorEvents["transaction"]) => {
      if (!transaction.docChanged) return;
      clearTimeout(timer);
      timer = setTimeout(refresh, 200);
    };
    editor.on("transaction", edited);
    return () => { clearTimeout(timer); editor.off("transaction", edited); };
  }, [editor, comments, highlight]);

  useEffect(() => {
    if (panelOpen && !active) { setSelection(null); return; }
    setSelection(null);
    const root = editor.view.dom;
    // A read-only editor also exposes native selections, without moving its PM caret.
    function readSelection() {
      const range = selectedRange(root);
      setSelection(range?.toString().trim() ? range.cloneRange() : null);
    }
    function keyboardShortcut(event: KeyboardEvent) {
      if (!canComment || !(event.metaKey || event.ctrlKey) || !event.altKey || event.code !== "KeyM" || event.isComposing) return;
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
  }, [editor, canComment, panelOpen, active]);

  async function copySelection(range: Range) {
    try {
      const text = editor.view.dom.ownerDocument.getSelection()?.toString() || range.toString();
      await navigator.clipboard.writeText(text);
      setSelection(null);
      showToast({ title: "已复制" });
    } catch (error) { reportError(error); }
  }

  if ((panelOpen && !active) || !selection) return null;
  return <Popover open onOpenChange={open => { if (!open) setSelection(null); }}>
    <PopoverContent anchor={selection} side="top" sideOffset={8} size="xs" className="w-auto flex-row gap-0.5 rounded-xl p-1"
      initialFocus={false} finalFocus={false} aria-label="选区操作" onMouseDown={event => event.preventDefault()}>
      <Button type="button" size="icon" variant="ghost" title="复制" aria-label="复制" onClick={() => void copySelection(selection)}>
        <Copy aria-hidden="true" />
      </Button>
      {canComment && <Button type="button" size="icon" variant="ghost" title="评论" aria-label="划词评论"
        aria-keyshortcuts="Control+Alt+M Meta+Alt+M" onClick={() => discussRange(editor, selection, onDiscuss)}>
        <MessageSquare aria-hidden="true" />
      </Button>}
    </PopoverContent>
  </Popover>;
}
