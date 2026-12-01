import { Extension, type Editor } from "@tiptap/core";
import type { ResolvedPos } from "@tiptap/pm/model";
import { Plugin, PluginKey } from "@tiptap/pm/state";
import { Decoration, DecorationSet } from "@tiptap/pm/view";
import { absolutePositionToRelativePosition, relativePositionToAbsolutePosition, ySyncPluginKey } from "y-prosemirror";
import * as Y from "yjs";
import type { DocumentPresence } from "./collaboration-provider";

const presenceKey = new PluginKey<DecorationSet>("orbis-presence");

function* nearbyBlocks(point: ResolvedPos): Generator<string> {
  for (let depth = point.depth; depth > 0; depth--) {
    const id = point.node(depth).attrs.orbisId;
    if (typeof id === "string") yield id;
  }
  // 新建的整节还没有共享位置，向两侧查找最近的已提交段落。
  const parent = point.doc,
    index = point.index(0);
  for (let distance = 1; distance < parent.childCount; distance++) {
    for (const next of [index - distance, index + distance]) {
      const id = parent.maybeChild(next)?.attrs.orbisId;
      if (typeof id === "string") yield id;
    }
  }
}

export function reportEditingPosition(
  editor: Editor,
  report?: (ids: Iterable<string>, cursor?: Y.RelativePosition) => void,
) {
  if (!report || !editor.isFocused) return;
  const point = editor.state.selection.$head;
  const sync = ySyncPluginKey.getState(editor.state);
  const cursor = sync?.binding?.mapping.size
    ? absolutePositionToRelativePosition(point.pos, sync.type, sync.binding.mapping)
    : undefined;
  report(nearbyBlocks(point), cursor);
}

function marker(member: DocumentPresence) {
  const caret = document.createElement("span");
  caret.contentEditable = "false";
  caret.className = "orbis-collaborator-marker";
  caret.dataset.collaborator = member.user_id;
  caret.dataset.collaborationSession = member.session_id;
  const label = document.createElement("span");
  label.textContent = `${member.user_name} · ${member.editing ? "正在编辑" : "正在查看"}`;
  caret.append(label);
  return caret;
}

export const CollaborationPresence = Extension.create<{ members: () => DocumentPresence[] }>({
  name: "orbisPresence",
  addOptions: () => ({ members: () => [] }),
  addProseMirrorPlugins() {
    const members = this.options.members;
    return [
      new Plugin({
        key: presenceKey,
        state: {
          init: () => DecorationSet.empty,
          apply(tr, previous, _oldState, state) {
            if (!tr.getMeta(presenceKey)) return tr.docChanged ? previous.map(tr.mapping, tr.doc) : previous;
            const peers = members().filter((peer) => peer.block_id);
            if (!peers.length) return DecorationSet.empty;
            const positions = new Map<string, { start: number; end: number }>();
            const wanted = new Set(peers.map((peer) => peer.block_id));
            tr.doc.descendants((node, pos) => {
              if (wanted.has(node.attrs.orbisId))
                positions.set(node.attrs.orbisId, { start: node.isLeaf ? pos : pos + 1, end: pos + node.nodeSize - 1 });
            });
            const sync = ySyncPluginKey.getState(state);
            const decorations: Decoration[] = [];
            for (const peer of peers) {
              const block = positions.get(peer.block_id!);
              if (!block) continue;
              let position = block.start;
              if (sync?.binding?.mapping.size && peer.cursor) {
                const [kind, client, clock, assoc] = peer.cursor.split(":");
                const id = Y.createID(Number(client), Number(clock));
                const relative = new Y.RelativePosition(
                  kind === "t" ? id : null,
                  null,
                  kind === "i" ? id : null,
                  Number(assoc),
                );
                // A stale selection can outlive its paragraph during local reordering.
                if (Y.createAbsolutePositionFromRelativePosition(relative, sync.doc)) {
                  const resolved = relativePositionToAbsolutePosition(
                    sync.doc,
                    sync.type,
                    relative,
                    sync.binding.mapping,
                  );
                  if (resolved !== null && resolved >= block.start && resolved <= block.end) position = resolved;
                }
              }
              decorations.push(
                Decoration.widget(position, () => marker(peer), {
                  side: -1,
                  key: `${peer.session_id}:${peer.user_name}:${peer.editing}`,
                }),
              );
            }
            return DecorationSet.create(tr.doc, decorations);
          },
        },
        props: { decorations: (state) => presenceKey.getState(state) },
      }),
    ];
  },
});

export function refreshPresence(editor: Editor) {
  if (!editor.isDestroyed)
    editor.view.dispatch(editor.state.tr.setMeta(presenceKey, true).setMeta("addToHistory", false));
}
