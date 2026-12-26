import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import { ChevronRight } from "@orbis/ui/icons";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@orbis/ui/tabs";
import notebookArtwork from "./assets/notebook-home.svg?no-inline";

const viewTabClassName = "h-full rounded-lg text-sm data-active:border-input/70 data-active:font-semibold";

type NotebookHomeProps = {
  groupName?: string;
  identity: ReactNode;
  actions?: ReactNode;
  notice?: ReactNode;
  directory: ReactNode;
  mindMap?: ReactNode;
};

export function NotebookHomeLayout({ groupName, identity, actions, notice, directory, mindMap }: NotebookHomeProps) {
  return (
    <div className="notebook-home min-h-full w-full bg-background p-7 min-[768px]:pt-0 max-[600px]:p-3">
      <nav className="mb-6 flex items-center gap-2 text-xs text-muted-foreground min-[768px]:mb-3 min-[768px]:h-14" aria-label="笔记本位置">
        <Link to="/documents" className="inline-flex shrink-0 items-center rounded-sm hover:text-foreground min-[768px]:min-h-7">我的文档</Link>
        {groupName ? <><ChevronRight aria-hidden="true" size={12} className="shrink-0" /><span className="truncate">{groupName}</span></> : null}
      </nav>
      <article className="@container/notebook flex min-h-[calc(100dvh-97px)] max-[767px]:min-h-[calc(100dvh-160px)] min-w-0 flex-col" aria-label="笔记本首页">
        <header className="notebook-page-header relative mb-5 flex min-h-40 items-center overflow-hidden rounded-2xl bg-muted px-9 py-6 @min-[680px]/notebook:pr-[36%] @max-[520px]/notebook:min-h-28 @max-[520px]/notebook:px-5 dark:bg-card">
          {identity}
          <img src={notebookArtwork} alt="" className="pointer-events-none absolute inset-y-0 right-0 h-full w-[40%] object-contain object-right select-none @max-[680px]/notebook:hidden dark:brightness-90" />
        </header>
        {notice}
        <Tabs defaultValue="directory" className="flex-1 gap-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <TabsList aria-label="笔记本视图" className="w-44 rounded-xl bg-secondary p-1 group-data-horizontal/tabs:h-10 @max-[360px]/notebook:w-36">
              <TabsTrigger value="directory" className={viewTabClassName}>目录</TabsTrigger>
              <TabsTrigger value="mind-map" disabled={!mindMap} className={viewTabClassName}>脑图</TabsTrigger>
            </TabsList>
            {actions}
          </div>
          {/* 切换期间 Base UI 会短暂保留旧面板，退出的内容不应继续占用画布高度。 */}
          <TabsContent value="directory" className="[&[inert]]:hidden">{directory}</TabsContent>
          {mindMap ? <TabsContent value="mind-map" className="flex flex-col [&[inert]]:hidden">{mindMap}</TabsContent> : null}
        </Tabs>
      </article>
    </div>
  );
}
