import { matchPath } from "react-router-dom";
import { releaseFeatures } from "../../shared/release-features";
import { DEFAULT_SIDEBAR_PREFERENCES } from "./workspace-sidebar-config";

export const DEFAULT_WORKSPACE_PATH = "/home";

// Keep existing document widths. Other menus own independent preferences.
const documentMenu = { id: "documents", title: "文档", preferences: DEFAULT_SIDEBAR_PREFERENCES } as const;
const pluginsMenu = { id: "plugins", title: "插件", preferences: { widthKey: "orbis.pluginsSidebarWidth" } } as const;
const botMenu = { id: "bots", title: "Bot", preferences: { widthKey: "orbis.botSidebarWidth" } } as const;
const settingsMenu = { id: "settings", title: "全部设置", preferences: { widthKey: "orbis.settingsSidebarWidth" } } as const;
const sitesMenu = { id: "sites", title: "站点发布", preferences: { widthKey: "orbis.sitesSidebarWidth" } } as const;

/** Both startup and the live frame reserve a second column only for areas with a menu. */
const WORKSPACE_AREAS = [
  { id: "search", title: "全局搜索", menu: documentMenu, roots: ["/search"] },
  { id: "home", title: "首页", menu: null, roots: [DEFAULT_WORKSPACE_PATH] },
  { id: "documents", title: "在线文档", menu: documentMenu, roots: ["/documents", "/collections", "/sheets"] },
  { id: "bots", title: "Bot", menu: botMenu, roots: ["/bots"] },
  { id: "sites", title: "站点发布", menu: releaseFeatures.sites ? sitesMenu : null, roots: ["/sites"] },
  { id: "plugins", title: "模型供应商", menu: pluginsMenu, roots: ["/plugins"] },
  { id: "settings", title: "全部设置", menu: settingsMenu, roots: ["/settings"] },
] as const;

type WorkspaceArea = (typeof WORKSPACE_AREAS)[number];

const defaultWorkspaceArea = WORKSPACE_AREAS.find(area => area.id === "home")!;

export function resolveWorkspaceArea(pathname: string): WorkspaceArea {
  return WORKSPACE_AREAS.find((area) =>
    area.roots.some((root) => pathname === root || pathname.startsWith(`${root}/`)),
  ) ?? defaultWorkspaceArea;
}

export function usesDocumentPageLayout(pathname: string) {
  return Boolean(matchPath("/documents", pathname) || matchPath("/documents/recent", pathname) || matchPath("/collections/:collectionId", pathname));
}
