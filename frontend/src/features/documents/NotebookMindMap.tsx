import { useLayoutEffect, useMemo, useRef, useState, type PointerEvent } from "react";
import { Button } from "@orbis/ui/button";
import { cn } from "@orbis/ui/cn";
import { Maximize, Minus, Plus } from "@orbis/ui/icons";

import type { NoteTreeItem } from "../../shared/api/schemas";
import { LoadingState } from "../../shared/ui/LoadingState";
import { DocumentKindIcon } from "./DocumentKindIcon";
import { DocumentLink } from "./DocumentLink";
import { useNoteTree } from "./queries";

const BRANCH_WIDTH = 200;
const CHILD_WIDTH = 180;
const NODE_HEIGHT = 36;
const ROOT_GAP = 116;
const CHILD_GAP = 88;
const BRANCH_STEP = 90;
const CHILD_STEP = 54;
const MAP_PADDING = 16;
const PAN_INSET = 64;
const DEFAULT_ZOOM = 100;
const MIN_ZOOM = 50;
const MAX_ZOOM = 150;
const ZOOM_STEP = 25;

type MapNode = { note: NoteTreeItem; x: number; y: number; width: number; parent?: MapNode };

function layoutMindMap(items: NoteTreeItem[], expanded: ReadonlySet<string>, viewportWidth: number) {
  // 优先缩短连线，再压缩节点宽度，窄屏也能同时看见根节点和第一层。
  const available = viewportWidth - MAP_PADDING * 2;
  const gap = Math.max(40, Math.min(ROOT_GAP, available - 2 * BRANCH_WIDTH));
  const branchWidth = Math.max(112, Math.min(BRANCH_WIDTH, Math.floor((available - gap) / 2)));
  const nodes: MapNode[] = [];
  const rowStep = items.some(note => expanded.has(note.id) && note.children.length) ? CHILD_STEP : BRANCH_STEP;
  let row = 0;
  let right = MAP_PADDING + branchWidth;

  function visit(note: NoteTreeItem, parent?: MapNode): MapNode {
    const width = parent ? CHILD_WIDTH : branchWidth;
    const x = parent ? parent.x + parent.width + CHILD_GAP : MAP_PADDING + branchWidth + gap;
    right = Math.max(right, x + width);
    const node = { note, x, width, y: 0, parent };
    nodes.push(node);
    const children = expanded.has(note.id) ? note.children.map(child => visit(child, node)) : [];
    node.y = children.length ? (children[0].y + children[children.length - 1].y) / 2 : MAP_PADDING + row++ * rowStep + NODE_HEIGHT / 2;
    return node;
  }

  const branches = items.map(note => visit(note));
  const rowsHeight = Math.max(0, row - 1) * rowStep + NODE_HEIGHT;
  const height = MAP_PADDING * 2 + rowsHeight;
  const rootY = branches.length ? (branches[0].y + branches[branches.length - 1].y) / 2 : height / 2;
  return { nodes, rootY, branchWidth, height, width: right + MAP_PADDING };
}

function centerViewport(region: HTMLDivElement) {
  region.scrollLeft = (region.scrollWidth - region.clientWidth) / 2;
  region.scrollTop = (region.scrollHeight - region.clientHeight) / 2;
}

function BranchToggle({ open, label, count, onToggle }: {
  open: boolean;
  label: string;
  count: number;
  onToggle: () => void;
}) {
  return (
    <Button
      type="button"
      size="icon-sm"
      variant="outline"
      className="absolute -right-3 top-1/2 size-6 -translate-y-1/2 rounded-full bg-card text-foreground shadow-xs"
      aria-label={`${open ? "收起" : "展开"}${label}`}
      aria-expanded={open}
      title={open ? "收起分支" : `展开 ${count} 个子节点`}
      onClick={onToggle}
    >
      {open ? <Minus aria-hidden="true" /> : <Plus aria-hidden="true" />}
    </Button>
  );
}

export function NotebookMindMap({ notebookId, title }: { notebookId: string; title: string }) {
  const tree = useNoteTree(notebookId);
  const items = tree.data?.items;
  const [rootOpen, setRootOpen] = useState(true);
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(() => new Set());
  const [zoom, setZoom] = useState(DEFAULT_ZOOM);
  const scroller = useRef<HTMLDivElement>(null);
  const [viewport, setViewport] = useState({ width: 0, height: 0 });
  const drag = useRef<{ id: number; x: number; y: number; left: number; top: number } | null>(null);
  const didPan = useRef(false);
  const branchAnchor = useRef<{ id: string; y: number } | null>(null);
  const map = useMemo(() => layoutMindMap(rootOpen && items ? items : [], expanded, viewport.width), [items, expanded, rootOpen, viewport.width]);
  const scale = zoom / DEFAULT_ZOOM;
  const visible = !tree.isLoading && !tree.isError && Boolean(items?.length);

  useLayoutEffect(() => {
    const region = scroller.current;
    if (!region) return;
    const measure = () => {
      const width = region.clientWidth;
      const height = region.clientHeight;
      setViewport(old => old.width === width && old.height === height ? old : { width, height });
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(region);
    return () => observer.disconnect();
  }, [visible]);

  useLayoutEffect(() => {
    if (scroller.current) centerViewport(scroller.current);
  }, [viewport, visible, rootOpen, notebookId]);

  // 保持视口中心指向同一块图，避免缩放后丢失刚拖到的分支。
  const previousZoom = useRef(zoom);
  useLayoutEffect(() => {
    const region = scroller.current;
    const ratio = zoom / previousZoom.current;
    previousZoom.current = zoom;
    if (!region || ratio === 1) return;
    const x = region.clientWidth / 2 - PAN_INSET;
    const y = region.clientHeight / 2 - PAN_INSET;
    region.scrollLeft = x + (region.scrollLeft - x) * ratio;
    region.scrollTop = y + (region.scrollTop - y) * ratio;
  }, [zoom]);

  function resetView() {
    if (scroller.current) centerViewport(scroller.current);
    setZoom(DEFAULT_ZOOM);
  }

  function startPan(event: PointerEvent<HTMLDivElement>) {
    didPan.current = false;
    if (event.button !== 0 || event.pointerType === "touch" || (event.target as Element).closest("button")) return;
    const region = event.currentTarget;
    drag.current = { id: event.pointerId, x: event.clientX, y: event.clientY, left: region.scrollLeft, top: region.scrollTop };
    // 在原目标捕获，未拖动时保留链接的点击、键盘与新标签打开行为。
    (event.target as Element).setPointerCapture(event.pointerId);
  }

  function pan(event: PointerEvent<HTMLDivElement>) {
    const start = drag.current;
    if (!start || start.id !== event.pointerId) return;
    const dx = event.clientX - start.x;
    const dy = event.clientY - start.y;
    if (!didPan.current && Math.hypot(dx, dy) < 4) return;
    didPan.current = true;
    event.currentTarget.scrollLeft = start.left - dx;
    event.currentTarget.scrollTop = start.top - dy;
  }

  // 子树展开后行距可能改变，保持点中的分支在原高度，并给新一层留出空间。
  useLayoutEffect(() => {
    const anchor = branchAnchor.current;
    const region = scroller.current;
    if (!region || !anchor) return;
    branchAnchor.current = null;
    const node = map.nodes.find(item => item.note.id === anchor.id);
    if (!node) return;
    region.scrollTop += (node.y - anchor.y) * scale;
    if (expanded.has(anchor.id)) {
      const right = (node.x + node.width + CHILD_GAP + CHILD_WIDTH + MAP_PADDING) * scale;
      region.scrollLeft = Math.max(region.scrollLeft, right - PAN_INSET);
    }
  }, [map, expanded, scale]);

  function toggleBranch(id: string, y: number) {
    branchAnchor.current = { id, y };
    setExpanded(current => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  if (tree.isLoading) return <LoadingState label="正在读取脑图…" />;
  if (tree.isError) return <p role="alert" className="text-sm text-muted-foreground">无法读取笔记本目录。<Button variant="ghost" size="sm" onClick={() => void tree.refetch()}>重试</Button></p>;
  if (!items?.length) return <p className="rounded-lg bg-sidebar p-6 text-sm text-muted-foreground">新建文档后，脑图会显示笔记本的目录结构。</p>;

  return (
    <div className="flex min-w-0 flex-1 flex-col gap-3.5">
      {/* 四周留出平移空间，小图也能拖动。触屏与触控板使用原生滚动。 */}
      <div
        ref={scroller}
        role="region"
        aria-label="笔记本目录脑图"
        tabIndex={0}
        className="min-h-48 min-w-0 flex-1 cursor-grab overflow-auto overscroll-contain rounded-xl bg-muted/35 [background-image:radial-gradient(var(--border)_1px,transparent_1px)] [background-size:18px_18px] [contain:size] [overflow-anchor:none] [scrollbar-width:none] select-none active:cursor-grabbing"
        onPointerDown={startPan}
        onPointerMove={pan}
        onLostPointerCapture={event => {
          if (drag.current?.id === event.pointerId) drag.current = null;
        }}
        onClickCapture={event => {
          if (didPan.current && event.detail > 0) {
            event.preventDefault();
            event.stopPropagation();
          }
        }}
      >
        <div className="box-content" style={{
          width: map.width * scale,
          height: map.height * scale,
          paddingInline: Math.max(0, viewport.width - PAN_INSET),
          paddingBlock: Math.max(0, viewport.height - PAN_INSET),
        }}>
          <div className="relative size-full overflow-hidden">
            <div className="absolute start-0 top-0 origin-top-left" style={{ width: map.width, height: map.height, transform: `scale(${scale})` }}>
              <svg className="pointer-events-none absolute inset-0 text-(--ob-notebook-map-line)" width={map.width} height={map.height} fill="none" stroke="currentColor" aria-hidden="true">
                {map.nodes.map(({ note, x, y, parent }) => {
                  const startX = parent ? parent.x + parent.width : MAP_PADDING + map.branchWidth;
                  const startY = parent?.y ?? map.rootY;
                  const mid = (x + startX) / 2;
                  return <path key={note.id} d={`M${startX} ${startY} C${mid} ${startY} ${mid} ${y} ${x} ${y}`} strokeWidth="1.5" />;
                })}
              </svg>
              <div className="absolute flex h-9 items-center justify-center rounded-lg bg-primary ps-2 pe-4 text-primary-foreground" style={{ left: MAP_PADDING, top: map.rootY - NODE_HEIGHT / 2, width: map.branchWidth }} title={title}>
                <span className="line-clamp-2 text-center text-sm font-semibold leading-4 wrap-anywhere @max-[460px]/notebook:text-xs">{title}</span>
                <BranchToggle open={rootOpen} label="脑图根节点" count={items.length} onToggle={() => setRootOpen(open => !open)} />
              </div>
              {map.nodes.map(({ note, x, y, width }) => (
                <div key={note.id} className={cn("absolute flex h-9 items-center rounded-lg border border-border bg-card px-3", note.children.length > 0 && "pe-5")} style={{ left: x, top: y - NODE_HEIGHT / 2, width }}>
                  <DocumentLink noteId={note.id} to={`/documents/${note.id}`} draggable={false} className="flex h-full min-w-0 items-center gap-2 rounded-md text-[13px] hover:underline" title={note.title}>
                    <DocumentKindIcon note={note} />
                    <span className="truncate">{note.title}</span>
                  </DocumentLink>
                  {note.children.length > 0 && <BranchToggle open={expanded.has(note.id)} label={`脑图分支：${note.title}`} count={note.children.length} onToggle={() => toggleBranch(note.id, y)} />}
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
      <div className="flex shrink-0 flex-wrap items-center gap-2 text-xs text-muted-foreground">
        <span>拖动画布平移 · 点击加减号展开或收起 · 点击标题打开页面</span>
        <div role="group" aria-label="脑图视图控制" className="ms-auto flex shrink-0 items-center gap-1">
          <Button type="button" size="icon-sm" variant="ghost" aria-label="缩小脑图" disabled={zoom <= MIN_ZOOM} onClick={() => setZoom(value => value - ZOOM_STEP)}><Minus aria-hidden="true" /></Button>
          <output aria-label="脑图缩放比例" className="min-w-10 text-center tabular-nums">{zoom}%</output>
          <Button type="button" size="icon-sm" variant="ghost" aria-label="放大脑图" disabled={zoom >= MAX_ZOOM} onClick={() => setZoom(value => value + ZOOM_STEP)}><Plus aria-hidden="true" /></Button>
          <Button type="button" size="icon-sm" variant="ghost" aria-label="重置脑图视图" onClick={resetView}><Maximize aria-hidden="true" /></Button>
        </div>
      </div>
    </div>
  );
}
