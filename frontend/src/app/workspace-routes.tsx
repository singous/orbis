import { lazy } from "react";
import { Navigate, useLocation, type RouteObject } from "react-router-dom";
import type { WorkspaceLoadingKind } from "../features/workspace/WorkspaceLoadingContent";

const ModelProvidersPage = lazy(() => import("../features/model-providers/ModelProvidersPage"));
const BotsPage = lazy(() => import("../features/bots/BotsPage"));
const QuickNotesPage = lazy(() => import("../features/quick-notes/QuickNotesPage").then(module => ({ default: module.QuickNotesPage })));
const SheetsHome = lazy(() => import("../features/sheets/SheetsHome").then(m => ({default:m.SheetsHome})));
const SheetPage = lazy(() => import("../features/sheets/SheetPage").then(m => ({default:m.SheetPage})));
const SearchPage = lazy(() => import("../features/search/SearchPage").then((module) => ({ default: module.SearchPage })));
const SearchOpenPage = lazy(() => import("../features/search/SearchOpenPage").then((module) => ({ default: module.SearchOpenPage })));
const SitesPage = lazy(() => import("../features/sites/SitesPage").then(module => ({ default: module.SitesPage })));
const SiteEditorPage = lazy(() => import("../features/sites/SiteEditorPage").then((module) => ({ default: module.SiteEditorPage })));
const HomePage = lazy(() => import("../features/home/HomePage").then(module => ({ default: module.HomePage })));
const DocumentOverviewPage = lazy(() => import("../features/documents/DocumentOverviewPage").then(module => ({ default: module.DocumentOverviewPage })));
const RecentDocumentsPage = lazy(() => import("../features/documents/RecentDocumentsPage").then(module => ({ default: module.RecentDocumentsPage })));
const LegacyDocumentSearchRedirect = lazy(() => import("../features/search/LegacyDocumentSearchRedirect").then(module => ({ default: module.LegacyDocumentSearchRedirect })));
const ArchivePage = lazy(() => import("../features/documents/ArchivePage").then(module => ({ default: module.ArchivePage })));
const NotebookPage = lazy(() => import("../features/documents/NotebookPage").then(module => ({ default: module.NotebookPage })));
const AccountSettingsPage = lazy(() => import("../features/account/AccountSettingsPage").then(module => ({ default: module.AccountSettingsPage })));
const DocumentRoute = lazy(() => import("./DocumentRoute").then(module => ({ default: module.DocumentRoute })));
const MemberSettingsPage = lazy(() => import("../features/members/MemberSettingsPage").then(module => ({ default: module.MemberSettingsPage })));

function NotebookShelfRedirect() {
  const { search, hash, state } = useLocation();
  return <Navigate replace to={{ pathname: "/documents", search, hash }} state={state} />;
}

/** All private pages share the same authenticated layout route. */
export type WorkspaceRouteHandle = { workspaceLoading: WorkspaceLoadingKind };

export const workspaceRoutes: (RouteObject & { handle?: WorkspaceRouteHandle })[] = [
  { path: "/bots/:botId?", element: <BotsPage /> },
  { path: "/documents/quick-notes", element: <QuickNotesPage /> },
  { path: "/sheets", element: <SheetsHome /> },
  { path: "/sheets/:sheetId", element: <SheetPage /> },
  { path: "/search", element: <SearchPage /> },
  { path: "/search/open", element: <SearchOpenPage /> },
  { path: "/sites", element: <SitesPage /> },
  { path: "/sites/:siteId", element: <SiteEditorPage /> },
  { path: "/plugins", element: <Navigate to="/plugins/model-providers" replace /> },
  { path: "/plugins/model-providers", element: <ModelProvidersPage /> },
  { path: "/home", element: <HomePage /> },
  { path: "/documents", element: <DocumentOverviewPage />, handle: { workspaceLoading: "notebook-shelf" } },
  { path: "/documents/recent", element: <RecentDocumentsPage /> },
  { path: "/documents/collections", element: <NotebookShelfRedirect />, handle: { workspaceLoading: "notebook-shelf" } },
  { path: "/documents/search", element: <LegacyDocumentSearchRedirect /> },
  { path: "/documents/archive", element: <ArchivePage /> },
  { path: "/collections/:collectionId", element: <NotebookPage />, handle: { workspaceLoading: "notebook" } },
  { path: "/settings/account", element: <AccountSettingsPage /> },
  { path: "/documents/:noteId", element: <DocumentRoute />, handle: { workspaceLoading: "document" } },
  { path: "/settings/members", element: <MemberSettingsPage /> },
];
