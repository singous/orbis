import {RequireAuth} from "../../shared/auth/RequireAuth";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Link, MemoryRouter, Route,Routes,useLocation } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { authStore } from "../../shared/auth/auth-store";
import { DocumentShell } from "../documents/DocumentShell";
import { WorkspaceShell } from "./WorkspaceShell";

const originalMatchMedia = window.matchMedia;
const originalHost = window.__ORBIS_HOST__;

function setViewport(width: number) {
  Object.defineProperty(window, "matchMedia", {
    configurable: true,
    value: (query: string) => ({
      matches: width <= Number(query.match(/max-width:\s*(\d+)px/)?.[1] ?? 0),
      media: query,
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
    }),
  });
}

function Providers({ children, client }: { children: React.ReactNode; client?: QueryClient }) {
  return (
    <QueryClientProvider client={client ?? new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      {children}
    </QueryClientProvider>
  );
}

const user = {bio: null, avatar_asset_id: null, profile_version: 1,
  id: "018ff7c4-a5b6-7000-8000-000000000001",
  email: "owner@orbis.test",
  display_name: "Orbis Owner",
  preferred_workspace_id: "018ff7c4-a5b6-7000-8000-000000000002",
  created_at_ms: 1,
  updated_at_ms: 1,
};

const workspace = {
  id: "018ff7c4-a5b6-7000-8000-000000000002",
  name: "Orbis Workspace",
  role: "owner" as const,
  created_at_ms: 1,
  updated_at_ms: 1,
};

function CurrentPath() {
  const location = useLocation();
  return <output aria-label="current path">{location.pathname}{location.search}</output>;
}

function renderShell(initialEntry="/documents",contextPanel?:React.ReactNode,sectionMenu?:React.ReactNode){
  const shell=<WorkspaceShell sectionTitle="测试工作台" sidebar={sectionMenu?{title:"业务目录",content:sectionMenu}:undefined} contextPanel={contextPanel}><div>文档内容</div></WorkspaceShell>;
  return render(<Providers><MemoryRouter initialEntries={[initialEntry]}><Routes><Route path="/login" element={<div>登录</div>}/><Route path="*" element={<RequireAuth>{shell}</RequireAuth>}/></Routes><CurrentPath/></MemoryRouter></Providers>);
}

describe("WorkspaceShell (desktop surface)", () => {
  beforeEach(() => {
    window.__ORBIS_HOST__ = { surface: "desktop" };
    window.localStorage.clear();
    setViewport(1440);
    act(() => {
      authStore.setState({ accessToken: "access-token", refreshToken: "refresh-token", user, workspace });
    });
  });

  afterEach(() => {
    cleanup();
    act(() => authStore.getState().clearSession());
    Object.defineProperty(window, "matchMedia", { configurable: true, value: originalMatchMedia });
    window.__ORBIS_HOST__ = originalHost;
    vi.restoreAllMocks();
  });

  it.each([["/documents", "文档导航"]])("provides secondary navigation by default on %s", (path, navigationName) => {
    renderShell(path);

    expect(screen.getByRole("navigation", { name: "业务板块" })).toBeInTheDocument();
    expect(screen.getByRole("navigation", { name: navigationName })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "收起侧栏" })).toBeInTheDocument();
  });

  it.each(["/sites", "/sites/guide"])("hides deferred site navigation on %s", path => {
    renderShell(path);
    expect(screen.queryByRole("link", { name: "站点" })).not.toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "我的站点" })).not.toBeInTheDocument();
    expect(screen.queryByRole("navigation", { name: "站点导航" })).not.toBeInTheDocument();
    expect(screen.queryByRole("region", { name: "侧栏" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "收起侧栏" })).not.toBeInTheDocument();
    expect(screen.queryByRole("separator", { name: "调整侧栏宽度" })).not.toBeInTheDocument();
  });

  it("reserves the function menu for areas with navigation", async () => {
    const actor = userEvent.setup();
    renderShell("/home");
    const rail = screen.getByRole("complementary", { name: "应用导航" });
    const documents = within(rail).getByRole("link", { name: "在线文档" });
    expect(within(rail).getByRole("link", { name: "首页" })).toHaveAttribute("aria-current", "page");
    expect(within(rail).queryByRole("button", { name: /新建资产|搜索/ })).not.toBeInTheDocument();
    expect(screen.queryByRole("navigation", { name: "文档导航" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "收起侧栏" })).not.toBeInTheDocument();
    expect(screen.queryByRole("separator", { name: "调整侧栏宽度" })).not.toBeInTheDocument();
    await actor.hover(documents);
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    await actor.click(documents);
    expect(screen.getByRole("status", { name: "current path" })).toHaveTextContent("/documents");
    const menu = screen.getByRole("navigation", { name: "文档导航" });
    expect(within(menu).getByRole("link", { name: "开始" })).toHaveAttribute("aria-current", "page");
    expect(within(menu).getByRole("link", { name: "回收站" })).toBeVisible();
  });

  it("restores the document menu after visiting home from a collapsed sidebar", async () => {
    const actor = userEvent.setup();
    renderShell("/documents/quick-notes");
    const rail = screen.getByRole("navigation", { name: "业务板块" });
    await actor.click(screen.getByRole("button", { name: "收起侧栏" }));
    await actor.click(within(rail).getByRole("link", { name: "首页" }));
    expect(screen.getByRole("status", { name: "current path" })).toHaveTextContent("/home");
    expect(screen.queryByRole("button", { name: "展开侧栏" })).not.toBeInTheDocument();
    await actor.click(within(rail).getByRole("link", { name: "在线文档" }));
    expect(screen.getByRole("navigation", { name: "文档导航" })).toBeVisible();
  });

  it("expands the active area's collapsed menu without navigating away from its current page", async () => {
    const actor = userEvent.setup();
    renderShell("/documents/recent");
    await actor.click(screen.getByRole("button", { name: "收起侧栏" }));
    await actor.click(within(screen.getByRole("complementary", { name: "应用导航" })).getByRole("link", { name: "在线文档" }));
    expect(screen.getByRole("navigation", { name: "文档导航" })).toBeVisible();
    expect(screen.getByRole("status", { name: "current path" })).toHaveTextContent("/documents/recent");
  });

  it.each([
    ["/settings/account", "设置导航", ["个人资料", "成员管理"]],
  ] as const)("limits the secondary menu to its own area on %s", (path, label, links) => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(<Providers client={client}><MemoryRouter initialEntries={[path]}><WorkspaceShell>内容</WorkspaceShell></MemoryRouter></Providers>);

    const menu = screen.getByRole("navigation", { name: label });
    expect(within(menu).getAllByRole("link").map((link) => link.textContent)).toEqual(links);
    expect(screen.queryByRole("button", { name: "新建资产" })).not.toBeInTheDocument();
    expect(client.getQueryCache().getAll()).toHaveLength(0);
  });

  it("keeps the area selected while switching its internal pages and replaces menus between areas", async () => {
    const actor = userEvent.setup();
    renderShell("/documents");
    const rail = screen.getByRole("navigation", { name: "业务板块" });
    await actor.click(within(screen.getByRole("navigation", { name: "文档导航" })).getByRole("link", { name: "最近编辑" }));

    expect(within(rail).getByRole("link", { name: "在线文档" })).toHaveAttribute("aria-current", "page");
    expect(within(screen.getByRole("navigation", { name: "文档导航" })).getByRole("link", { name: "最近编辑" })).toHaveAttribute("aria-current", "page");
    expect(within(screen.getByRole("navigation", { name: "文档导航" })).getByRole("link", { name: "开始" })).not.toHaveAttribute("aria-current");
    const home = within(rail).getByRole("link", { name: "首页" });
    await actor.click(home);

    expect(home).toHaveAttribute("aria-current", "page");
    expect(within(rail).getByRole("link", { name: "在线文档" })).not.toHaveAttribute("aria-current");
    expect(screen.queryByRole("link", { name: "回收站" })).not.toBeInTheDocument();
  });

  it("resets collapse when switching areas and returning to a previous tab", async () => {
    const actor = userEvent.setup();
    renderShell("/settings/account");
    const rail = screen.getByRole("navigation", { name: "业务板块" });
    await actor.click(screen.getByRole("button", { name: "收起侧栏" }));
    expect(screen.getByRole("button", { name: "展开侧栏" })).toBeInTheDocument();
    await actor.click(within(rail).getByRole("link", { name: "在线文档" }));
    expect(screen.getByRole("navigation", { name: "文档导航" })).toBeVisible();
    expect(screen.getByRole("button", { name: "收起侧栏" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "展开侧栏" })).toBeNull();
    await actor.click(screen.getByRole("button", { name: "收起侧栏" }));
    await actor.click(screen.getByRole("button", { name: "打开用户菜单" }));
    await actor.click(await screen.findByRole("menuitem", { name: "账号" }));
    expect(screen.getByRole("navigation", { name: "设置导航" })).toBeVisible();
    expect(window.localStorage.getItem("orbis.sidebarCollapsed")).toBeNull();
  });

  it("resets collapse when entering another page within the same area", async () => {
    const actor = userEvent.setup();
    renderShell("/settings/members");
    await actor.click(screen.getByRole("button", { name: "收起侧栏" }));
    await actor.click(screen.getByRole("button", { name: "打开用户菜单" }));
    await actor.click(await screen.findByRole("menuitem", { name: "账号" }));
    expect(screen.getByRole("status", { name: "current path" })).toHaveTextContent("/settings/account");
    expect(screen.getByRole("navigation", { name: "设置导航" })).toBeVisible();
    expect(screen.getByRole("button", { name: "收起侧栏" })).toBeInTheDocument();
  });

  it.each(["/collections/notebook-id", "/documents/note-id", "/documents/search"])("keeps nested document routes in the document area on %s", (path) => {
    renderShell(path);
    expect(within(screen.getByRole("navigation", { name: "业务板块" })).getByRole("link", { name: "在线文档" })).toHaveAttribute("aria-current", "page");
    expect(screen.getByRole("navigation", { name: "文档导航" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "新建资产" })).not.toBeInTheDocument();
  });

  it("provides settings navigation on account settings", () => {
    renderShell("/settings/account");

    expect(screen.getByRole("navigation", { name: "设置导航" })).toBeInTheDocument();
    expect(screen.getByRole("region", { name: "主工作区" })).toHaveTextContent("文档内容");
  });

  it("mounts the supplied notebook directory inside the navigation frame", () => {
    renderShell("/documents", undefined, <nav aria-label="测试功能"><Link to="/documents">文档概览</Link></nav>);

    expect(screen.getByRole("navigation", { name: "业务板块" })).toBeInTheDocument();
    expect(screen.getByRole("navigation", { name: "测试功能" })).toBeInTheDocument();
    expect(screen.queryByRole("navigation", { name: "文档导航" })).not.toBeInTheDocument();
    expect(screen.getByText("测试工作台")).toBeInTheDocument();
  });

  it("preserves labelled business links while secondary navigation is collapsed", async () => {
    const actor = userEvent.setup();
    renderShell();

    await actor.click(screen.getByRole("button", { name: "收起侧栏" }));

    expect(window.localStorage.getItem("orbis.sidebarCollapsed")).toBeNull();
    expect(screen.queryByRole("navigation", { name: "文档导航" })).not.toBeInTheDocument();
    await waitFor(() => expect(screen.getByRole("button", { name: "展开侧栏" })).toHaveFocus());
    const rail = screen.getByRole("navigation", { name: "业务板块" });
    expect(within(rail).getByRole("link", { name: "在线文档" })).toHaveAttribute("href", "/documents");
    expect(screen.queryByRole("button", { name: "搜索文档" })).not.toBeInTheDocument();

    await actor.click(screen.getByRole("button", { name: "展开侧栏" }));
    expect(screen.getByRole("navigation", { name: "文档导航" })).toBeInTheDocument();
    await waitFor(() => expect(screen.getByRole("button", { name: "收起侧栏" })).toHaveFocus());
    expect(window.localStorage.getItem("orbis.sidebarCollapsed")).not.toBe("1");
  });

  it("starts expanded even if legacy collapse storage says collapsed", () => {
    window.localStorage.setItem("orbis.sidebarCollapsed", "1");
    renderShell();
    expect(screen.queryByRole("button", { name: "展开侧栏" })).toBeNull();
    expect(screen.getByRole("navigation", { name: "文档导航" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "收起侧栏" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "打开用户菜单" })).toBeInTheDocument();
  });

  it("opens global search from the document menu without replacing the current page or its URL", async () => {
    const actor = userEvent.setup();
    renderShell("/documents");

    const trigger = screen.getByRole("button", { name: "搜索文档" });
    await actor.click(trigger);
    const input = await screen.findByRole("combobox", { name: "搜索任何内容" });
    await actor.type(input, "设计 规范");

    const destination = new URL(screen.getByLabelText("current path").textContent ?? "", "https://orbis.test");
    expect(destination.pathname).toBe("/documents");
    expect(destination.search).toBe("");
    await actor.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "全局搜索" })).not.toBeInTheDocument());
    await waitFor(() => expect(trigger).toHaveFocus());
  });

  it("keeps the optional context panel inside the main workspace column", () => {
    renderShell("/documents", <div>上下文内容</div>);

    const mainWorkspace = screen.getByRole("region", { name: "主工作区" });
    const contextPanel = screen.getByRole("complementary", { name: "上下文面板" });
    expect(mainWorkspace).toContainElement(contextPanel);
    expect(contextPanel).toHaveTextContent("上下文内容");
  });

  it("keeps account and document controls inside the mobile drawer", () => {
    setViewport(390);
    renderShell();

    expect(screen.queryByRole("navigation", { name: "业务板块" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "打开主导航" })).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByRole("button", { name: "打开用户菜单" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "搜索文档" })).not.toBeInTheDocument();
    expect(screen.queryByRole("navigation", { name: "文档导航" })).not.toBeInTheDocument();
  });

  it("opens mobile navigation while ignoring legacy desktop collapse storage", async () => {
    window.localStorage.setItem("orbis.sidebarCollapsed", "1");
    setViewport(390);
    const actor = userEvent.setup();
    renderShell();

    await actor.click(screen.getByRole("button", { name: "打开主导航" }));

    expect(screen.getByRole("navigation", { name: "业务板块" })).toBeInTheDocument();
    expect(screen.getByRole("navigation", { name: "文档导航" })).toBeInTheDocument();
    expect(window.localStorage.getItem("orbis.sidebarCollapsed")).toBe("1");
  });

  it("closes the mobile navigation through Escape, backdrop and navigation links", async () => {
    setViewport(390);
    const actor = userEvent.setup();
    renderShell("/documents", undefined, <nav aria-label="测试功能"><Link to="/documents/recent">最近编辑</Link></nav>);
    const trigger = screen.getByRole("button", { name: "打开主导航" });

    await actor.click(trigger);
    expect(trigger).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByRole("navigation", { name: "测试功能" })).toBeInTheDocument();
    await actor.keyboard("{Escape}");
    expect(trigger).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByRole("navigation", { name: "测试功能" })).not.toBeInTheDocument();

    await actor.click(trigger);
    await actor.click(screen.getByRole("button", { name: "关闭主导航" }));
    expect(trigger).toHaveAttribute("aria-expanded", "false");

    await actor.click(trigger);
    await actor.click(within(screen.getByRole("navigation", { name: "测试功能" })).getByRole("link", { name: "最近编辑" }));
    expect(trigger).toHaveAttribute("aria-expanded", "false");
    expect(screen.getByRole("status", { name: "current path" })).toHaveTextContent("/documents/recent");
  });

  it("keeps search shortcuts inside the mobile drawer until it is dismissed", async () => {
    setViewport(390);
    const actor = userEvent.setup();
    renderShell();
    const navigationTrigger = screen.getByRole("button", { name: "打开主导航" });

    await actor.click(navigationTrigger);
    const drawerFocus = document.activeElement;
    expect(document.querySelector(".workspace-content")).toHaveAttribute("inert");

    await actor.keyboard("{Meta>}k{/Meta}");
    expect(document.activeElement).toBe(drawerFocus);
    await actor.keyboard("{Control>}k{/Control}");
    expect(document.activeElement).toBe(drawerFocus);
    expect(navigationTrigger).toHaveAttribute("aria-expanded", "true");

    await actor.keyboard("{Escape}");
    expect(document.querySelector(".workspace-content")).not.toHaveAttribute("inert");
    await actor.keyboard("{Control>}k{/Control}");
    await waitFor(() => expect(screen.getByRole("combobox", { name: "搜索任何内容" })).toHaveFocus());
  });

  it("dismisses document search before closing its mobile drawer", async () => {
    setViewport(390);
    const actor = userEvent.setup();
    renderShell();
    const navigationTrigger = screen.getByRole("button", { name: "打开主导航" });

    await actor.click(navigationTrigger);
    const searchTrigger = screen.getByRole("button", { name: "搜索文档" });
    searchTrigger.focus();
    await actor.keyboard("{Enter}");
    expect(screen.getByRole("dialog", { name: "全局搜索" })).toBeInTheDocument();

    await actor.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "全局搜索" })).not.toBeInTheDocument());
    expect(navigationTrigger).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByRole("navigation", { name: "文档导航" })).toBeInTheDocument();
    await waitFor(() => expect(searchTrigger).toHaveFocus());

    await actor.keyboard("{Escape}");
    expect(navigationTrigger).toHaveAttribute("aria-expanded", "false");
    expect(navigationTrigger).toHaveFocus();
  });

  it("collapses the mobile document context drawer when its panel is closed", async () => {
    setViewport(390);
    const actor = userEvent.setup();
    render(
      <Providers>
        <MemoryRouter initialEntries={["/documents"]}>
          <DocumentShell contextPanel={<nav aria-label="测试文档目录">文档目录</nav>}>
            <div>文档内容</div>
          </DocumentShell>
        </MemoryRouter>
      </Providers>,
    );
    const trigger = screen.getByRole("button", { name: "打开文档目录" });

    await actor.click(trigger);
    expect(trigger).toHaveAttribute("aria-expanded", "true");
    await actor.click(screen.getByRole("button", { name: "收起上下文面板" }));
    expect(trigger).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByRole("navigation", { name: "测试文档目录" })).not.toBeInTheDocument();

    await actor.click(trigger);
    expect(trigger).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByRole("navigation", { name: "测试文档目录" })).toBeInTheDocument();
  });

  it("keeps mobile navigation and context drawers mutually exclusive", async () => {
    setViewport(390);
    const actor = userEvent.setup();
    renderShell("/documents", <div>上下文内容</div>);
    const navigation = screen.getByRole("button", { name: "打开主导航" });
    const context = screen.getByRole("button", { name: "打开文档目录" });

    await actor.click(navigation);
    await actor.click(context);
    expect(navigation).toHaveAttribute("aria-expanded", "false");
    expect(context).toHaveAttribute("aria-expanded", "true");

    await actor.click(navigation);
    expect(navigation).toHaveAttribute("aria-expanded", "true");
    expect(context).toHaveAttribute("aria-expanded", "false");
  });

  it("hides workspace members from a normal user menu", async () => {
    act(() => authStore.setState({ workspace: { ...workspace, role: "viewer" } }));
    const actor = userEvent.setup();
    renderShell();

    await actor.click(screen.getByRole("button", { name: "打开用户菜单" }));
    expect(screen.queryByRole("menuitem", { name: "工作空间成员" })).not.toBeInTheDocument();
  });

  it("preserves navigation and logout semantics in the user menu", async () => {
    const actor = userEvent.setup();
    renderShell();

    await actor.click(screen.getByRole("button", { name: "打开用户菜单" }));
    expect(await screen.findByRole("menuitem", { name: "工作空间成员" })).toHaveAttribute("href", "/settings/members");
    expect(screen.getByRole("menuitem", { name: "账号" })).toHaveAttribute("href", "/settings/account");
    expect(screen.getByRole("menuitem", { name: "退出登录" })).toBeInTheDocument();
    await actor.click(screen.getByRole("menuitem", { name: "账号" }));
    expect(screen.getByRole("status", { name: "current path" })).toHaveTextContent("/settings/account");
  });

  it("opens the workspace chooser and restores focus after Escape", async () => {
    const actor = userEvent.setup();
    vi.spyOn(globalThis, "fetch").mockImplementation(async input => {
      const items = String(input).includes("/api/v1/workspaces?") ? [workspace] : [];
      return new Response(JSON.stringify({ code: "OK", message: "成功", request_id: "workspace-list", data: { items, pagination: { page: 1, page_size: 100, total: items.length } } }), { headers: { "Content-Type": "application/json" } });
    });
    renderShell("/home");
    const trigger = screen.getByRole("button", { name: "切换工作空间" });
    await actor.click(trigger);
    expect(screen.getByRole("dialog", { name: "切换工作空间" })).toBeInTheDocument();
    expect(await screen.findByRole("button", { name: `切换到 ${workspace.name}` })).toHaveAttribute("aria-current", "true");
    await actor.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "切换工作空间" })).not.toBeInTheDocument());
    await waitFor(() => expect(trigger).toHaveFocus());
  });

  it("closes user actions on Escape and returns focus to the trigger", async () => {
    const actor = userEvent.setup();
    renderShell();
    const trigger = screen.getByRole("button", { name: "打开用户菜单" });

    await actor.click(trigger);
    (await screen.findByRole("menuitem", { name: "账号" })).focus();
    await actor.keyboard("{Escape}");

    expect(trigger).toHaveAttribute("aria-expanded", "false");
    await waitFor(() => expect(screen.queryByRole("menuitem", { name: "账号" })).not.toBeInTheDocument());
    await waitFor(() => expect(trigger).toHaveFocus());
  });

  it("clears the session and returns to login when the user logs out", async () => {
    vi.spyOn(globalThis,"fetch").mockResolvedValueOnce(new Response(JSON.stringify({code:"OK",message:"已退出",request_id:"logout",data:null}),{headers:{"Content-Type":"application/json"}}));
    const actor = userEvent.setup();
    renderShell();

    await actor.click(screen.getByRole("button", { name: "打开用户菜单" }));
    await actor.click(await screen.findByRole("menuitem", { name: "退出登录" }));

    await waitFor(()=>expect(authStore.getState().accessToken).toBeNull());
    expect(screen.getByRole("status", { name: "current path" })).toHaveTextContent("/login");
  });

  it("keeps planned areas visible without exposing unfinished routes", () => {
    renderShell();
    const rail = screen.getByRole("navigation", { name: "业务板块" });

    expect(within(rail).getAllByRole("link").map((link) => link.getAttribute("href"))).toEqual(["/home", "/documents", "/bots", "/plugins/model-providers"]);
    const planned = within(rail).getAllByRole("button");
    expect(planned.map(item => item.getAttribute("aria-label"))).toEqual(["资产库", "知识库", "记忆空间"]);
    for (const item of planned) {
      expect(item).toHaveAttribute("aria-disabled", "true");
      expect(item).not.toHaveAttribute("aria-current");
    }
  });

});
