import type { Node as PMNode } from "@tiptap/pm/model";
import { MAX_COMMENT_PARTS, MAX_COMMENT_QUOTE, type CommentAnchor } from "../../collaboration/schemas";
import { fingerprintText } from "../../content/codecs/collaboration-fingerprint";

type Part = CommentAnchor["parts"][number];
type Range = { from: number; to: number };
type Source = Pick<Part, "block_id" | "cell">;
type TextRegion = Source & { text: string; pos: number; offset: number };
type TextIndex = { ordered: TextRegion[]; bySource: Map<string, TextRegion[]> };

const textKey = ({ block_id, cell }: Source) => cell ? `${block_id}/${cell.row}/${cell.column}` : block_id;
const indexes = new WeakMap<PMNode, TextIndex>();

// Walk each node once. Lists and quotes inherit their stored block identity,
// while cells use their physical row and column in the persisted table.
function textIndex(doc: PMNode): TextIndex {
  const cached = indexes.get(doc);
  if (cached) return cached;
  const index: TextIndex = { ordered: [], bySource: new Map() };

  function visit(node: PMNode, pos: number, parent?: Source) {
    const source: Source | undefined = !parent?.cell && node.attrs.orbisId ? { block_id: node.attrs.orbisId } : parent;
    if (node.isTextblock && source) {
      const key = textKey(source);
      const regions = index.bySource.get(key) ?? [];
      const previous = regions.at(-1);
      // Storage joins paragraphs in the same table cell with one newline.
      const offset = previous ? previous.offset + previous.text.length + 1 : 0;
      const region = { ...source, text: node.textBetween(0, node.content.size, "", "\n"), pos: pos + 1, offset };
      regions.push(region);
      index.bySource.set(key, regions);
      index.ordered.push(region);
    } else if (node.type.name === "table" && source) {
      node.forEach((row, rowOffset, rowIndex) => row.forEach((cell, cellOffset, column) => {
        visit(cell, pos + rowOffset + cellOffset + 2, { block_id: source.block_id, cell: { row: rowIndex, column } });
      }));
    } else {
      node.forEach((child, offset) => visit(child, pos + 1 + offset, source));
    }
  }

  visit(doc, -1);
  indexes.set(doc, index);
  return index;
}

function sourceText(regions: TextRegion[]) {
  return regions.length === 1 ? regions[0].text : regions.map(region => region.text).join("\n");
}

export function captureCommentAnchor(doc: PMNode, from: number, to: number): CommentAnchor {
  const index = textIndex(doc);
  const parts: Part[] = [];
  let length = 0;
  for (const region of index.ordered) {
    if (region.pos >= to) break;
    const left = Math.max(0, from - region.pos);
    const right = Math.min(region.text.length, to - region.pos);
    if (right <= left) continue;
    const quote = region.text.slice(left, right);
    length += Array.from(quote).length;
    if (length > MAX_COMMENT_QUOTE || parts.length >= MAX_COMMENT_PARTS) {
      throw new Error(`请缩短选区，最多可引用 ${MAX_COMMENT_PARTS} 段、${MAX_COMMENT_QUOTE} 个字符。`);
    }
    const source = sourceText(index.bySource.get(textKey(region))!);
    const start = Array.from(source.slice(0, region.offset + left)).length;
    // The quote can become ambiguous between opening the composer and posting.
    parts.push({ block_id: region.block_id, cell: region.cell, start, quote, source_hash: fingerprintText(source) });
  }
  if (!parts.some(part => part.quote.trim())) throw new Error("请先选中要评论的正文。");
  return { parts };
}

function locatePart(regions: TextRegion[], part: Part): Range | undefined {
  const source = sourceText(regions);
  let offset = source.indexOf(part.quote);
  if (offset < 0) return;
  if (part.source_hash) {
    // The original quote occurred more than once. Its offset is only reliable
    // while the source is identical, even if the old offset still matches.
    if (fingerprintText(source) !== part.source_hash) return;
    offset = Array.from(source).slice(0, part.start).join("").length;
    if (!source.startsWith(part.quote, offset)) return;
  } else if (offset !== source.lastIndexOf(part.quote)) {
    return;
  }
  const end = offset + part.quote.length;
  const region = regions.find(item => item.offset <= offset && end <= item.offset + item.text.length);
  if (!region) return;
  return { from: region.pos + offset - region.offset, to: region.pos + end - region.offset };
}

export function locateCommentAnchor(doc: PMNode, anchor: CommentAnchor): Range[] | undefined {
  const { bySource } = textIndex(doc);
  const ranges: Range[] = [];
  for (const part of anchor.parts) {
    const range = locatePart(bySource.get(textKey(part)) ?? [], part);
    if (!range || (ranges.length && range.from < ranges[ranges.length - 1].to)) return;
    ranges.push(range);
  }
  return ranges;
}
