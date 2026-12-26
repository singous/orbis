import { lazy, Suspense, useCallback, useId, useLayoutEffect, useRef, useState, useSyncExternalStore, type ReactNode, type Ref } from "react";
import { reportError } from "../../../shared/api/request-feedback";
import { LoadingState } from "../../../shared/ui/LoadingState";
import { NAVIGATE_OUTLINE_EVENT } from "./outline-navigation";
import { Button } from "@orbis/ui/button";
import { ChevronLeft } from "@orbis/ui/icons";
import { Portal } from "@orbis/ui/portal";
import { useEditorCommentHost } from "./EditorToolbarHost";
import { editorLayoutClassName } from "./document-chrome";
import { EditorOutline, type Heading } from "./EditorOutline";
import type { SelectionPanelProps } from "../../collaboration/SelectionCommentPanel";
import { extractPlainTextV2, type NoteBlocksV2, type OrbisBlock } from "../../content/blocks";
import type { BlockLoadState } from "./content-window";

const SelectionCommentPanel = lazy(() => import("../../collaboration/SelectionCommentPanel"));
const MAX_COMMENT_WIDTH = 280;
const MIN_COMMENT_WIDTH = 252;
const MAX_OUTLINE_WIDTH = 224;
const MIN_OUTLINE_WIDTH = 168;
const MIN_CANVAS_WIDTH = 552; // 紧凑双栏时保留 480px 正文和两侧各 36px 操作空间。

type IndexedHeading=Heading & {root_index:number;parent_id?:string|null};

/** Only changed headings notify the outline; body keystrokes stay in the editor. */
export class EditorOutlineStore {
  #headings: Heading[] = [];
  #listeners = new Set<() => void>();
  #cache = new WeakMap<OrbisBlock, Heading>();
  #remote: IndexedHeading[] = [];
  #boundary = Infinity;
  #roots: OrbisBlock[] = [];
  #sourceRoots = new Map<number,string>();
  #states: ReadonlyMap<string,BlockLoadState> = new Map();
  setRemote(headings: IndexedHeading[], boundary: number) { this.#remote = headings; this.#boundary = boundary; this.#publish(); }
  setBoundary(boundary: number) { this.#boundary = boundary; }
  setReadState(states: ReadonlyMap<string,BlockLoadState>) { this.#states=states; }
  isPayloadLoaded(id: string) { return this.#states.get(id)?.payload_loaded !== false; }
  setSourceRoots(roots: OrbisBlock[],firstPosition=0) {
    for(const [index,root] of roots.entries())this.#sourceRoots.set(firstPosition+index,root.id);
  }
  reset() { this.#remote=[];this.#sourceRoots.clear();this.#roots=[];this.#states=new Map(); }
  subscribe = (listener: () => void) => { this.#listeners.add(listener); return () => this.#listeners.delete(listener); };
  snapshot = () => this.#headings;
  update(blocks: NoteBlocksV2) { this.#roots=blocks.blocks;this.#publish(); }
  #collectHeadings(block: OrbisBlock, headings: Heading[]) {
    if (block.type === "heading" && this.#states.get(block.id)?.payload_loaded !== false) {
      let heading = this.#cache.get(block);
      if (!heading) {
        heading = { id: block.id, level: Number(block.props.level ?? 1), text: extractPlainTextV2([{ ...block, children: [] }]) || "未命名标题" };
        this.#cache.set(block, heading);
      }
      headings.push(heading);
    }
    for (const child of block.children) this.#collectHeadings(child, headings);
  }

  #publish() {
    // 完整协作文档没有远端占位标题，输入时无需为每个正文块建立合并索引。
    if (!this.#remote.length) {
      const next: Heading[] = [];
      for (const root of this.#roots) this.#collectHeadings(root, next);
      this.#commit(next);
      return;
    }
    const known=new Set<string>(),rootIDs=new Set(this.#roots.map(root=>root.id));
    const collect=(blocks:OrbisBlock[])=>{for(const block of blocks){known.add(block.id);collect(block.children);}};
    collect(this.#roots);
    const pending=new Map<string,IndexedHeading[]>();
    const indexedByRoot=new Map<string,IndexedHeading[]>();
    for(const heading of this.#remote){const rootID=this.#sourceRoots.get(heading.root_index);if(rootID){const entries=indexedByRoot.get(rootID)??[];entries.push(heading);indexedByRoot.set(rootID,entries);}}
    const tail:Heading[]=[];
    for(const heading of this.#remote){
      const state=this.#states.get(heading.id);
      if(known.has(heading.id)&&state?.payload_loaded!==false)continue;
      if(heading.parent_id&&this.#states.has(heading.parent_id)&&!known.has(heading.parent_id))continue;
      const sourceRoot=this.#sourceRoots.get(heading.root_index);
      if(sourceRoot){
        if(!rootIDs.has(sourceRoot))continue;
        const entries=pending.get(sourceRoot)??[];entries.push(heading);pending.set(sourceRoot,entries);
      }else if(heading.root_index>=this.#boundary)tail.push(heading);
    }
    const next:Heading[]=[];
    for(const root of this.#roots){
      const loaded:Heading[]=[];
      this.#collectHeadings(root, loaded);
      if (!indexedByRoot.has(root.id)) {
        next.push(...loaded);
        continue;
      }
      const unresolved=pending.get(root.id)??[];
      // Preserve indexed descendants while this root still owns an unread subtree or payload.
      const unread=(block:OrbisBlock):boolean=>{const state=this.#states.get(block.id);return Boolean(state&&(!state.children_loaded||!state.payload_loaded))||block.children.some(unread);};
      const retain=new Set((unread(root)?unresolved:[]).map(heading=>heading.id));
      const loadedIDs=new Set(loaded.map(heading=>heading.id));
      const after=new Map<string,Heading[]>();let anchor="";
      for(const indexed of indexedByRoot.get(root.id)??[]){
        if(loadedIDs.has(indexed.id)){anchor=indexed.id;continue;}
        if(retain.has(indexed.id)){const entries=after.get(anchor)??[];entries.push(indexed);after.set(anchor,entries);}
      }
      next.push(...after.get("")??[]);
      for(const heading of loaded)next.push(heading,...after.get(heading.id)??[]);
    }
    next.push(...tail);
    this.#commit(next);
  }

  #commit(next: Heading[]) {
    if (next.length === this.#headings.length && next.every((heading, index) => {
      const previous = this.#headings[index];
      return heading.id === previous.id && heading.level === previous.level && heading.text === previous.text;
    })) return;
    this.#headings = next;
    this.#listeners.forEach(listener => listener());
  }
}

export function EditorLayout({ outlineStore, children, loadOutlineContent, pending, comments, commentToggle }: {
  outlineStore: EditorOutlineStore;
  children: ReactNode;
  loadOutlineContent?: () => Promise<void>;
  pending?: boolean;
  comments?: SelectionPanelProps;
  commentToggle?: { ref: Ref<HTMLButtonElement>; onClick: () => void };
}) {
  const layoutRef = useRef<HTMLDivElement>(null);
  const [loading, setLoading] = useState(false);
  const navigation = useRef(0);
  const contentLoad = useRef<Promise<void> | null>(null);
  const navigateHeading = useCallback(async (id: string) => {
    const layout = layoutRef.current;
    if (!layout) return;
    const request = ++navigation.current;
    try {
      if ((!outlineStore.isPayloadLoaded(id) || !layout.querySelector(`[data-orbis-block-id="${CSS.escape(id)}"]`)) && loadOutlineContent) {
        setLoading(true);
        // 多次点击共用正文加载请求，仅定位最后一次选择的标题。
        contentLoad.current ??= loadOutlineContent().finally(() => { contentLoad.current = null; });
        await contentLoad.current;
      }
      if (navigation.current !== request || layoutRef.current !== layout || !layout.isConnected) return;
      layout.querySelector(".ProseMirror")?.dispatchEvent(new CustomEvent(NAVIGATE_OUTLINE_EVENT, { detail: id }));
    } catch (error) {
      if (navigation.current === request && layout.isConnected) reportError(error);
    } finally {
      if (navigation.current === request) setLoading(false);
    }
  }, [outlineStore, loadOutlineContent]);
  const outline = useSyncExternalStore(outlineStore.subscribe, outlineStore.snapshot, outlineStore.snapshot);
  const [{ width, height }, setViewport] = useState({ width: 0, height: 0 });
  const [pinned, setPinned] = useState(false);
  useLayoutEffect(() => {
    const layout = layoutRef.current;
    if (!layout) return;
    const scroll = layout.closest<HTMLElement>(".document-scroll-region");
    const measure = () => {
      const width = layout.clientWidth;
      const height = scroll?.getBoundingClientRect().height ?? 0;
      setViewport(previous => previous.width === width && previous.height === height ? previous : { width, height });
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(scroll ?? layout);
    return () => observer.disconnect();
  }, []);

  const host = useEditorCommentHost();
  const panelId = useId();
  const commentWidth = Math.min(MAX_COMMENT_WIDTH, Math.max(MIN_COMMENT_WIDTH, width - MAX_OUTLINE_WIDTH - MIN_CANVAS_WIDTH));
  const dockComments = Boolean(comments) && width >= MIN_CANVAS_WIDTH + MIN_OUTLINE_WIDTH + commentWidth;
  const right = dockComments ? commentWidth : 0;
  const available = width - right - MIN_CANVAS_WIDTH;
  const canPin = width >= 640;
  const dockOutline = pinned && canPin && outline.length > 0;
  const left = dockOutline ? Math.max(MIN_OUTLINE_WIDTH, Math.min(MAX_OUTLINE_WIDTH, available)) : 0;
  // 只调整两侧子元素的尺寸。修改公共祖先的样式会触发正文重算和浮层主题同步。
  return <div ref={layoutRef} className={editorLayoutClassName}>
    {host && commentToggle && <Portal container={host}>
      <Button {...commentToggle} type="button" size="sm" variant="ghost" disabled={pending}
        className="editor-comment-toggle h-8 gap-2 text-[13px] aria-expanded:bg-sidebar-accent aria-expanded:text-sidebar-accent-foreground"
        aria-expanded={Boolean(comments)} aria-controls={comments ? panelId : undefined}>
        评论<ChevronLeft aria-hidden="true" className={comments ? "rotate-180" : undefined} />
      </Button>
    </Portal>}
    <EditorOutline width={left} viewportHeight={height} layout={layoutRef} headings={outline} loading={loading || Boolean(pending)}
      pinned={dockOutline} canPin={canPin} onPin={setPinned} onNavigate={navigateHeading} />
    {children}
    {comments && <div className="col-start-3 row-start-1 grid min-w-0 grid-cols-[minmax(0,1fr)] items-start self-stretch" style={{ width: right }}>
      <Suspense fallback={<LoadingState label="正在加载评论…" compact />}>
        <SelectionCommentPanel {...comments} panelId={panelId} viewportHeight={height} docked={dockComments} />
      </Suspense>
    </div>}
  </div>;
}
