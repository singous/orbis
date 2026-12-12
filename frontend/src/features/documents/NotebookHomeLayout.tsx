import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import { Card } from "@orbis/ui/card";
import { ChevronRight } from "../../shared/ui/icons";
import { ListTree, Network } from "@orbis/ui/icons";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@orbis/ui/tabs";

export function NotebookHomeLayout({ groupName, identity, actions, notice, children }: {
  groupName?: string;
  identity: ReactNode;
  actions?: ReactNode;
  notice?: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="notebook-home min-h-full w-full bg-(--ob-document-surface) p-7 min-[768px]:pt-0 max-[600px]:p-3">
      <nav className="mb-6 flex items-center gap-2 text-xs text-muted-foreground min-[768px]:mb-3 min-[768px]:h-14" aria-label="笔记本位置">
        <Link to="/documents" className="inline-flex shrink-0 items-center rounded-sm hover:text-foreground min-[768px]:min-h-7">我的文档</Link>
        {groupName ? <><ChevronRight aria-hidden="true" size={12} className="shrink-0" /><span className="truncate">{groupName}</span></> : null}
      </nav>
      <Card render={<article />} appearance="panel" className="flex min-h-[calc(100dvh-97px)] flex-col p-8 max-[600px]:p-5" aria-label="笔记本首页">
        <header className="notebook-page-header mb-7 flex flex-wrap items-start justify-between gap-4">
          {identity}
          {actions}
        </header>
        {notice}
        <section className="notebook-home-intro mb-7 flex flex-wrap items-baseline gap-x-4 gap-y-1 border-t border-transparent pt-5" aria-labelledby="notebook-welcome-heading">
          <h2 id="notebook-welcome-heading" className="text-sm font-medium">关于这个笔记本</h2>
          <p className="max-w-[46rem] text-[13px] leading-6 text-muted-foreground">笔记本就像一本书，让多篇文档结构化，方便知识的创作与沉淀。</p>
        </section>
        {children}
      </Card>
    </div>
  );
}

const viewTabClassName = "h-8 flex-none px-1 text-sm after:bg-(--ob-icon-blue) hover:bg-accent data-active:font-semibold";

export function NotebookHomeViews({ directory, mindMap }: { directory: ReactNode; mindMap?: ReactNode }) {
  return (
    <Tabs defaultValue="directory" className="flex-1 gap-2">
      <TabsList variant="line" aria-label="笔记本视图" className="w-full justify-start gap-5 border-b border-transparent px-0 group-data-horizontal/tabs:h-10">
        <TabsTrigger value="directory" className={viewTabClassName}><ListTree aria-hidden="true" className="size-[14px]" />目录</TabsTrigger>
        <TabsTrigger value="mind-map" disabled={!mindMap} className={viewTabClassName}><Network aria-hidden="true" className="size-[14px]" />脑图</TabsTrigger>
      </TabsList>
      {/* Base UI 在切换期间会短暂保留旧面板，退出的内容不应继续占用画布高度。 */}
      <TabsContent value="directory" className="[&[inert]]:hidden">{directory}</TabsContent>
      {mindMap ? <TabsContent value="mind-map" className="flex flex-col [&[inert]]:hidden">{mindMap}</TabsContent> : null}
    </Tabs>
  );
}
