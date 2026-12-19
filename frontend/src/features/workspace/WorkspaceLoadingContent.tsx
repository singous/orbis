import { useLocation } from "react-router-dom";
import { useStore } from "zustand";
import { lazy, Suspense } from "react";
import { LoadingState } from "../../shared/ui/LoadingState";
import { PageContainer, pageColumnClassName } from "../../shared/ui/PageContainer";
import { resolveWorkspaceArea } from "./workspace-areas";
import { HomeSurface, HomeHeader, HomeGrid, HomeCard, HomeCardHeading } from "../home/HomeLayout";
import { authStore } from "../../shared/auth/auth-store";
import { canMutateWorkspaceContent } from "./capabilities";
import { NotebookShelfActions, NotebookShelfCountPlaceholder, NotebookShelfLayout } from "../documents/NotebookShelfLayout";
import { NotebookHomeLayout, NotebookHomeViews } from "../documents/NotebookHomeLayout";
import { NotebookCoverPending } from "../documents/NotebookCoverIdentity";
import { DocumentPendingContent } from "../documents/DocumentPending";
import { EditorToolbarFrame } from "../documents/editor/EditorToolbarHost";

const BotPending = lazy(() => import("../bots/BotPending"));

export type WorkspaceLoadingKind = "document" | "notebook-shelf" | "notebook";

function NotebookShelfPending() {
  const canEdit = canMutateWorkspaceContent(useStore(authStore, state => state.workspace));
  return <NotebookShelfLayout description={<NotebookShelfCountPlaceholder />} actions={canEdit ? <NotebookShelfActions /> : null}>
    <LoadingState label="正在加载笔记本…" variant="cards" bones="notebook-shelf" />
  </NotebookShelfLayout>;
}

/** Startup and route loading reserve the destination's content geometry. */
export function WorkspaceLoadingContent({ loadingKind }: { loadingKind?: WorkspaceLoadingKind }) {
  const { pathname } = useLocation();
  if (loadingKind === "document") return <EditorToolbarFrame><DocumentPendingContent /></EditorToolbarFrame>;
  if (loadingKind === "notebook-shelf") return <NotebookShelfPending />;
  if (loadingKind === "notebook") return (
    <NotebookHomeLayout identity={<NotebookCoverPending />}>
      <NotebookHomeViews directory={<LoadingState label="正在读取笔记本目录…" />} />
    </NotebookHomeLayout>
  );
  const area = resolveWorkspaceArea(pathname);
  if (area.id === "bots") return <Suspense fallback={null}><BotPending /></Suspense>;
  if (area.id === "home") return <HomeSurface className="workspace-loading-home">
    <HomeHeader />
    <div role="status" aria-label="正在打开首页…" aria-busy="true" className="sr-only">正在打开首页…</div>
    <HomeGrid>
      <HomeCard className="home-welcome"><HomeCardHeading title="嗨，欢迎回来。" /></HomeCard>
      <HomeCard><HomeCardHeading title="快速记录" /></HomeCard>
      <HomeCard plain className="workspace-loading-panel"><HomeCardHeading title="最近编辑" /></HomeCard>
      <HomeCard plain className="workspace-loading-panel"><HomeCardHeading title="灵感足迹" /></HomeCard>
    </HomeGrid>
  </HomeSurface>;
  if (area.id === "documents") return <div className={pageColumnClassName}><LoadingState label="正在加载文档区…" /></div>;
  const models = area.id === "plugins";
  return <PageContainer title={area.title}><LoadingState label={models ? "正在加载模型供应商…" : `正在打开${area.title}…`}
    bones={models ? "model-list" : undefined} /></PageContainer>;
}
