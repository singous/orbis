import type { Editor } from "@tiptap/core";
import type { Node as PMNode } from "@tiptap/pm/model";
import { Plugin, PluginKey } from "@tiptap/pm/state";
import { Decoration, DecorationSet } from "@tiptap/pm/view";
import type { CommentAnchor, DiscussionTarget, DocumentComment } from "../../collaboration/schemas";
import { locateCommentAnchor } from "./comment-anchors";

const highlights = new PluginKey<DecorationSet>("orbis-comment-highlights");

type HighlightState = { comments: DocumentComment[]; active?: DiscussionTarget };

function decorations(doc: PMNode, { comments, active }: HighlightState) {
  const marks: Decoration[] = [];
  const selected = new Set(active && "comments" in active ? active.comments.map(item => item.id) : []);
  for (const comment of comments) {
    if (!comment.anchor || comment.is_resolved) continue;
    const className = selected.has(comment.id) ? "orbis-comment-highlight orbis-comment-active" : "orbis-comment-highlight";
    for (const range of locateCommentAnchor(doc, comment.anchor) ?? []) {
      marks.push(Decoration.inline(range.from, range.to, { class: className, "data-comment-id": comment.id }, { id: comment.id }));
    }
  }
  if (active && "anchor" in active) {
    for (const range of locateCommentAnchor(doc, active.anchor) ?? []) {
      marks.push(Decoration.inline(range.from, range.to, { class: "orbis-comment-active" }));
    }
  }
  return DecorationSet.create(doc, marks);
}

// Decorations belong to the view. They never enter Yjs, undo or a saved revision.
export function commentHighlightPlugin(open: (ids: Set<string>) => void) {
  return new Plugin<DecorationSet>({
    key: highlights,
    state: {
      init: () => DecorationSet.empty,
      apply(tr, previous) {
        const comments = tr.getMeta(highlights) as HighlightState | undefined;
        return comments ? decorations(tr.doc, comments) : previous.map(tr.mapping, tr.doc);
      },
    },
    props: {
      decorations: state => highlights.getState(state),
      handleClick(view, pos, event) {
        // 从评论输入框返回时，编辑器可能仍保留旧选区，以本次手势的浏览器选区为准。
        if (event.button !== 0 || event.shiftKey || !(event.target instanceof Element)) return false;
        const selection = view.dom.ownerDocument.getSelection();
        if (selection && !selection.isCollapsed && view.dom.contains(selection.anchorNode)) return false;
        const mark = event.target.closest(".orbis-comment-highlight");
        if (!mark) return false;
        // ProseMirror merges overlapping inline decorations into one span.
        // Hit the character inside that span, including clicks at its right edge.
        const start = view.posAtDOM(mark, 0);
        const end = view.posAtDOM(mark, mark.childNodes.length);
        const at = Math.max(start, Math.min(pos, end - 1));
        const hits = highlights.getState(view.state)?.find(at, at + 1) ?? [];
        const ids = new Set<string>(hits.filter(hit => hit.spec.id && hit.from <= at && at < hit.to).map(hit => hit.spec.id));
        if (!ids.size) return false;
        open(ids);
        return true;
      },
    },
  });
}

export function refreshCommentHighlights(editor: Editor, comments: DocumentComment[], active?: DiscussionTarget) {
  editor.view.dispatch(editor.state.tr.setMeta(highlights, { comments, active }).setMeta("addToHistory", false));
}

export function revealCommentQuote(editor: Editor, anchor: CommentAnchor) {
  const ranges = locateCommentAnchor(editor.state.doc, anchor);
  if (!ranges?.length) return null;
  const from = ranges[0].from;
  const end = ranges[ranges.length - 1].to;
  const currentText = editor.state.doc.textBetween(from, end, "\n", "\n");
  const quote = anchor.parts.map(part => part.quote).join("\n");
  // A later edit may have inserted unrelated text between quoted parts.
  const to = currentText === quote ? end : ranges[0].to;
  editor.chain().setTextSelection({ from, to }).scrollIntoView().run();

  const view = editor.view;
  if (!editor.isEditable) {
    // A read-only view doesn't own the browser selection while the sheet is
    // open. Apply the mapped range once the sheet returns focus to the reader.
    view.dom.addEventListener("focus", () => {
      const selection = editor.state.selection;
      const start = view.domAtPos(selection.from);
      const finish = view.domAtPos(selection.to);
      view.dom.ownerDocument.getSelection()?.setBaseAndExtent(start.node, start.offset, finish.node, finish.offset);
    }, { once: true });
  }
  return view.dom;
}
