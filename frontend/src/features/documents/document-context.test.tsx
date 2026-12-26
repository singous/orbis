import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { clearToasts } from "../../shared/ui/Toast";
import { cleanup, render as renderTestingLibrary, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { act } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { authStore } from "../../shared/auth/auth-store";
import { ApiError } from "../../shared/api/api-client";
import { Toaster } from "../../shared/ui/Toast";
import {
  DocumentContextPanel,
  DocumentContextSummaryProvider,
  useDocumentContextSummary,
} from "./DocumentContextPanel";
import { DocumentRoute } from "../../app/DocumentRoute";
import { DocumentShell } from "./DocumentShell";
import { NotebookMindMap } from "./NotebookMindMap";
import { NotebookPage } from "./NotebookPage";
import { NotebookSectionMenu } from "./NotebookSectionMenu";
import {
  documentContextStorageKey,
  readDocumentContextOpen,
  writeDocumentContextOpen,
} from "./document-context-state";

const mocks = vi.hoisted(() => ({
  refetchTree: vi.fn(),
  archiveNote: vi.fn(),updateNote:vi.fn(),
}));

let treeState: { data: { items: Array<Record<string, unknown>>;directory_version?:number } | undefined; isLoading: boolean; isError: boolean; refetch: () => void };
let noteState: { data: Record<string, unknown> | undefined; isError: boolean; error?: unknown; refetch: () => void };
let contentState: { data: Record<string, unknown> | undefined; isError: boolean; error?: unknown; refetch: () => void };

type BriefDocumentContextPanelProps = {
  notebookId: string;
  activeNoteId?: string;
  mobile?: boolean;
  onNavigate?: () => void;
  variant?: "side" | "main";
};

type PanelPropKeysAreExact =
  Exclude<keyof React.ComponentProps<typeof DocumentContextPanel>, keyof BriefDocumentContextPanelProps> extends never
    ? Exclude<keyof BriefDocumentContextPanelProps, keyof React.ComponentProps<typeof DocumentContextPanel>> extends never
      ? true
      : never
    : never;

const panelPropKeysAreExact: PanelPropKeysAreExact = true;
void panelPropKeysAreExact;

function render(ui: React.ReactElement) {
  return renderTestingLibrary(<QueryClientProvider client={new QueryClient()}>{ui}<Toaster /></QueryClientProvider>);
}

vi.mock("./queries", () => ({
  useNoteTree: () => treeState,
  useUpdateNotebook: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useDocumentGroups: () => ({
    data: {
      items: [{
        id: "018ff7c4-a5b6-7000-8000-000000000005",
        name: "默认分组",
        is_default: true,
        tenant_id: null,
        workspace_id: "workspace-1",
        owner_id: "018ff7c4-a5b6-7000-8000-000000000001",
        sort_order: 0,
        status: "active",
        created_at_ms: 1,
        updated_at_ms: 2,
      }],
    },
    isLoading: false,
    isError: false,
  }),
  useNotebook: () => ({ data: { id: "018ff7c4-a5b6-7000-8000-000000000002", title: "产品手册" }, isLoading: false, isError: false }),
  useNotebooks: () => ({
    data: {
      items: [{
        id: "018ff7c4-a5b6-7000-8000-000000000002",
        group_id: "018ff7c4-a5b6-7000-8000-000000000005",
        title: "产品手册",
        tenant_id: null,
        workspace_id: "workspace-1",
        owner_id: "018ff7c4-a5b6-7000-8000-000000000001",
        sort_order: 0,
        status: "active",
        created_at_ms: 1,
        updated_at_ms: 2,
      }],
    },
    isLoading: false,
    isError: false,
  }),
  useCreateNote: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useCreateNotebook: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useUpdateNote: () => ({ mutateAsync: mocks.updateNote, isPending: false }),
  useReorderNotes: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useArchiveNote: () => ({ mutateAsync: mocks.archiveNote, isPending: false }),
  useNote: () => noteState,
  useNoteContent: () => contentState,
  useSaveNoteContent: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useImportMarkdown: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useExportMarkdown: () => ({ mutateAsync: vi.fn(), isPending: false }),
}));

vi.mock("./editor/TiptapEditor", () => ({
  TiptapEditor: () => <div>编辑器仍可用</div>,
}));

const user = {bio: null, avatar_asset_id: null, profile_version: 1,
  id: "018ff7c4-a5b6-7000-8000-000000000001",
  email: "owner@orbis.test",
  display_name: "Orbis Owner",
  preferred_workspace_id: "workspace-1",
  created_at_ms: 1,
  updated_at_ms: 1,
};

const workspace = {
  id: "workspace-1",
  name: "Orbis Workspace",
  role: "owner" as const,
  created_at_ms: 1,
  updated_at_ms: 1,
};

const rootNote = {content_version:4,
  id: "018ff7c4-a5b6-7000-8000-000000000003",
  notebook_id: "018ff7c4-a5b6-7000-8000-000000000002",
  parent_id: null,
  sort_order: 0,
  title: "产品计划",
  tenant_id: null,
  workspace_id: "workspace-1",
  owner_id: user.id,
  created_at_ms: 1,
  updated_at_ms: 2,
  children: [
    {
      id: "018ff7c4-a5b6-7000-8000-000000000004",
      notebook_id: "018ff7c4-a5b6-7000-8000-000000000002",
      parent_id: "018ff7c4-a5b6-7000-8000-000000000003",
      sort_order: 0,
      title: "发布范围",
      tenant_id: null,
      workspace_id: "workspace-1",
      owner_id: user.id,
      created_at_ms: 1,
      updated_at_ms: 2,
      children: [],
    },
  ],
};

function renderPanel(props: Partial<React.ComponentProps<typeof DocumentContextPanel>> = {}) {
  return render(
    <MemoryRouter>
      <DocumentContextPanel
        notebookId="018ff7c4-a5b6-7000-8000-000000000002"
        activeNoteId="018ff7c4-a5b6-7000-8000-000000000004"
        {...props}
      />
    </MemoryRouter>,
  );
}

function CurrentPath() {
  return <output aria-label="current path">{useLocation().pathname}</output>;
}

function DocumentContextSummaryProbe() {
  const summary = useDocumentContextSummary();
  return <output aria-label="document context summary">{`${summary.noteCount}:${summary.rootCount}:${summary.noteIds.join(",")}:${summary.state}`}</output>;
}

describe("document context state", () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  afterEach(() => {
    window.localStorage.clear();
  });

  it("persists only the open state under the workspace-scoped key", () => {
    const key = "orbis.document-context.open.workspace-1";
    window.localStorage.setItem(key, "false");

    expect(documentContextStorageKey("workspace-1")).toBe(key);
    expect(readDocumentContextOpen("workspace-1")).toBe(false);

    writeDocumentContextOpen("workspace-1", true);

    expect(window.localStorage.getItem(key)).toBe("true");
    expect(window.localStorage).toHaveLength(1);
    expect(window.localStorage.key(0)).toBe(key);
  });

  it("defaults missing and malformed workspace state to open", () => {
    expect(readDocumentContextOpen("workspace-1")).toBe(true);
    window.localStorage.setItem("orbis.document-context.open.workspace-1", "expanded");
    expect(readDocumentContextOpen("workspace-1")).toBe(true);
  });
});

describe("DocumentContextPanel", () => {
  beforeEach(() => {
    window.localStorage.clear();
    mocks.refetchTree.mockReset();
    mocks.updateNote.mockReset();mocks.updateNote.mockResolvedValue({});
    mocks.archiveNote.mockReset();
    mocks.archiveNote.mockResolvedValue({directory_version:8});
    treeState = { data: { items: [rootNote],directory_version:7 }, isLoading: false, isError: false, refetch: mocks.refetchTree };
    noteState = {
      data: { ...rootNote, workspace_id: workspace.id },
      isError: false,
      refetch: vi.fn(),
    };
    contentState = {
      data: { note_id: rootNote.id, content_version: 1, blocks: { schema_version: 1, editor: "tiptap", doc: { type: "doc", content: [] }, plain_text: "" } },
      isError: false,
      refetch: vi.fn(),
    };
    act(() => {
      authStore.setState({ accessToken: "access-token", refreshToken: "refresh-token", user, workspace });
    });
  });

  afterEach(() => {
    cleanup();
    act(() => clearToasts());
    act(() => authStore.getState().clearSession());
  });

  it("renders a nested tree and marks the open note as the current page", () => {
    renderPanel();

    expect(screen.getByRole("link", { name: "产品计划" })).toHaveAttribute("href", "/documents/018ff7c4-a5b6-7000-8000-000000000003");
    expect(screen.getByRole("link", { name: "发布范围" })).toHaveAttribute("aria-current", "page");
  });

  it("expands mind map nodes independently and preserves open descendants across root collapse", async () => {
    const actor = userEvent.setup();
    const child = rootNote.children[0];
    treeState.data = { items: [{ ...rootNote, children: [{ ...child, children: [
      { ...child, id: "leaf", parent_id: child.id, title: "验收清单" },
    ] }] }] };
    render(<MemoryRouter><NotebookMindMap notebookId={rootNote.notebook_id} title="产品手册" /></MemoryRouter>);
    const map = within(screen.getByRole("region", { name: "笔记本目录脑图" }));
    const toggle = (name: string) => actor.click(map.getByRole("button", { name }));
    expect(map.queryByRole("link", { name: child.title })).not.toBeInTheDocument();
    await toggle("展开脑图分支：产品计划");
    await toggle("展开脑图分支：发布范围");
    expect(map.getByRole("link", { name: "验收清单" })).toHaveAttribute("href", "/documents/leaf");
    await toggle("收起脑图根节点");
    expect(map.queryAllByRole("link")).toHaveLength(0);
    await toggle("展开脑图根节点");
    expect(map.getAllByRole("link")).toHaveLength(3);
    await toggle("收起脑图分支：发布范围");
    expect(map.getAllByRole("link")).toHaveLength(2);
    await toggle("收起脑图分支：产品计划");
    expect(map.getAllByRole("link")).toHaveLength(1);
  });

  it("keeps the notebook homepage directory read-only even for its owner", async () => {
    treeState.data = { items: [rootNote, { ...rootNote, id: "sibling", title: "另一篇", children: [] }] };
    const actor = userEvent.setup();
    const view = renderPanel({ variant: "main" });
    expect(view.container.querySelector("[data-document-drag-row]")).toBeNull();
    expect(view.container.querySelector(".document-context-actions")).toBeNull();
    expect(screen.queryByRole("button", { name: /文档操作|预览文档|新建子文档|拖动排序/ })).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: "产品计划" })).not.toHaveAttribute("aria-keyshortcuts");
    await actor.click(screen.getByRole("button", { name: "收起子目录 产品计划" }));
    expect(screen.queryByRole("link", { name: "发布范围" })).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: "产品计划" })).toHaveAttribute("href", `/documents/${rootNote.id}`);
  });

  it("folds children independently of opening the parent and keeps the full summary", async () => {
    const actor = userEvent.setup();
    render(<MemoryRouter><DocumentContextSummaryProvider><DocumentContextPanel notebookId={rootNote.notebook_id} /><DocumentContextSummaryProbe /></DocumentContextSummaryProvider></MemoryRouter>);
    const disclosure = screen.getByRole("button", { name: "收起子目录 产品计划" });
    expect(disclosure).toHaveAttribute("aria-expanded", "true");
    await actor.click(disclosure);
    expect(screen.getByRole("button", { name: "展开子目录 产品计划" })).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByRole("link", { name: "发布范围" })).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: "产品计划" })).toHaveAttribute("href", `/documents/${rootNote.id}`);
    expect(screen.getByRole("status", { name: "document context summary" })).toHaveTextContent(`${2}:${1}:`);
  });

  it("restores folded branches and isolates preferences by notebook", async () => {
    const actor = userEvent.setup();
    const first = renderPanel({ activeNoteId: undefined });
    await actor.click(screen.getByRole("button", { name: "收起子目录 产品计划" }));
    first.unmount();
    const restored = renderPanel({ activeNoteId: undefined });
    expect(screen.queryByRole("link", { name: "发布范围" })).not.toBeInTheDocument();
    restored.unmount();
    renderPanel({ notebookId: "another-notebook", activeNoteId: undefined });
    expect(screen.getByRole("link", { name: "发布范围" })).toBeInTheDocument();
  });

  it("keeps main and sidebar branches independent and restores each preference", async () => {
    const actor = userEvent.setup();
    const panels = <MemoryRouter><DocumentContextPanel notebookId={rootNote.notebook_id} variant="main" /><DocumentContextPanel notebookId={rootNote.notebook_id} /></MemoryRouter>;
    const view = render(panels);
    const main = screen.getByRole("navigation", { name: "文档列表" });
    const side = screen.getByRole("navigation", { name: "笔记本文档" });
    expect(within(main).getByRole("button", { name: "展开子目录 产品计划" })).toHaveAttribute("aria-expanded", "false");
    expect(within(main).queryByRole("link", { name: "发布范围" })).not.toBeInTheDocument();
    expect(within(side).getByRole("link", { name: "发布范围" })).toBeInTheDocument();
    await actor.click(within(side).getByRole("button", { name: "收起子目录 产品计划" }));
    await actor.click(within(main).getByRole("button", { name: "展开子目录 产品计划" }));
    expect(within(side).queryByRole("link", { name: "发布范围" })).not.toBeInTheDocument();
    view.unmount();
    render(panels);
    expect(within(screen.getByRole("navigation", { name: "文档列表" })).getByRole("link", { name: "发布范围" })).toBeInTheDocument();
    expect(within(screen.getByRole("navigation", { name: "笔记本文档" })).queryByRole("link", { name: "发布范围" })).not.toBeInTheDocument();
  });

  it("reveals the active document path after opening a folded branch", async () => {
    const actor = userEvent.setup();
    const view = renderPanel({ activeNoteId: undefined });
    await actor.click(screen.getByRole("button", { name: "收起子目录 产品计划" }));
    view.unmount();
    renderPanel({ activeNoteId: rootNote.children[0].id });
    expect(await screen.findByRole("link", { name: "发布范围" })).toHaveAttribute("aria-current", "page");
  });

  it("keeps secondary document actions in the row menu", async () => {
    const actor = userEvent.setup();
    renderPanel();
    expect(screen.queryByRole("button", { name: "重命名 产品计划" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "归档 产品计划" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /预览文档/ })).not.toBeInTheDocument();
    await actor.click(screen.getByRole("button", { name: "文档操作 产品计划" }));
    expect(await screen.findByRole("menuitem", { name: "重命名" })).toBeInTheDocument();
    expect(screen.getByRole("menuitem", { name: "归档" })).toBeInTheDocument();
    expect(screen.getByRole("menuitem", { name: "新建子文档" })).toBeInTheDocument();
    expect(screen.queryByRole("menuitem", { name: "预览文档" })).not.toBeInTheDocument();
  });

  it("provides an explicit notebook home link beside the document tree", () => {
    render(<MemoryRouter initialEntries={[`/collections/${rootNote.notebook_id}`]}><NotebookSectionMenu notebookId={rootNote.notebook_id} /></MemoryRouter>);
    expect(screen.getByRole("link", { name: "笔记本首页" })).toHaveAttribute("href", `/collections/${rootNote.notebook_id}`);
    expect(screen.getByRole("link", { name: "笔记本首页" })).toHaveAttribute("aria-current", "page");
  });

  it("publishes the tree summary through React context using only the brief panel props", async () => {
    render(
      <MemoryRouter>
        <DocumentContextSummaryProvider>
          <DocumentContextPanel notebookId={rootNote.notebook_id} />
          <DocumentContextSummaryProbe />
        </DocumentContextSummaryProvider>
      </MemoryRouter>,
    );

    expect(await screen.findByRole("status", { name: "document context summary" })).toHaveTextContent(
      `${2}:${1}:${rootNote.id},${rootNote.children[0].id}:success`,
    );
  });

  it("does not offer document mutations to a Normal workspace member", () => {
    treeState.data = { items: [rootNote, { ...rootNote, id: "018ff7c4-a5b6-7000-8000-000000000006", title: "另一篇", sort_order: 1, children: [] }] };
    act(() => authStore.setState((state) => ({ ...state, workspace: state.workspace ? { ...state.workspace, role: "viewer" } : null })));

    renderPanel();

    expect(screen.queryByRole("button", { name: "新建文档" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "新建子文档 发布范围" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "归档 发布范围" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "拖动排序 产品计划" })).not.toBeInTheDocument();
  });

  it("does not offer document mutations without a current workspace", () => {
    act(() => authStore.setState((state) => ({ ...state, workspace: null })));

    renderPanel();

    expect(screen.queryByRole("button", { name: "新建文档" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "新建子文档 发布范围" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "归档 发布范围" })).not.toBeInTheDocument();
  });

  it("keeps tree failures free of persistent retry notices", () => {
    treeState = { data: undefined, isLoading: false, isError: true, refetch: mocks.refetchTree };
    renderPanel();
    expect(screen.queryByRole("button", { name: "重试加载目录" })).not.toBeInTheDocument();
    expect(mocks.refetchTree).not.toHaveBeenCalled();
  });

  it("closes mobile navigation after following a document link", async () => {
    const onNavigate = vi.fn();
    const actor = userEvent.setup();
    renderPanel({ mobile: true, onNavigate });

    await actor.click(screen.getByRole("link", { name: "发布范围" }));

    expect(onNavigate).toHaveBeenCalledOnce();
  });

  it("returns to the collection after archiving the open document", async () => {
    const actor = userEvent.setup();
    render(
      <MemoryRouter initialEntries={[`/documents/${rootNote.children[0].id}`]}>
        <DocumentContextPanel notebookId={rootNote.notebook_id} activeNoteId={rootNote.children[0].id} />
        <CurrentPath />
      </MemoryRouter>,
    );

    await actor.click(screen.getByRole("button", { name: "文档操作 发布范围" }));
    await actor.click(await screen.findByRole("menuitem", { name: "归档" }));

    await waitFor(() => expect(screen.getByRole("status", { name: "current path" })).toHaveTextContent(`/collections/${rootNote.notebook_id}`));
    expect(mocks.archiveNote).toHaveBeenCalledWith({ id: rootNote.children[0].id, archived: true,expected_directory_version:7 });
  });

  it("archives a document without adding an undo action to its toast", async () => {
    const actor = userEvent.setup();
    renderPanel({ activeNoteId: undefined });

    await actor.click(screen.getByRole("button", { name: "文档操作 产品计划" }));
    await actor.click(await screen.findByRole("menuitem", { name: "归档" }));
    expect(screen.queryByRole("button", { name: "撤销" })).not.toBeInTheDocument();

    expect(mocks.archiveNote).toHaveBeenNthCalledWith(1, { id: rootNote.id, archived: true,expected_directory_version:7 });
    expect(mocks.archiveNote).toHaveBeenCalledOnce();
    await waitFor(() => expect(screen.queryByRole("button", { name: "撤销" })).not.toBeInTheDocument());
  });

  it("keeps the editor available when only its contextual tree fails", async () => {
    treeState = { data: undefined, isLoading: false, isError: true, refetch: mocks.refetchTree };
    render(
      <MemoryRouter initialEntries={[`/documents/${rootNote.id}`]}>
        <Routes><Route path="/documents/:noteId" element={<DocumentRoute />} /></Routes>
      </MemoryRouter>,
    );

    expect(await screen.findByText("编辑器仍可用")).toBeInTheDocument();
    expect(screen.queryByText("目录加载失败")).not.toBeInTheDocument();
  });

  it("returns unavailable direct notes to the collections function", async () => {
    noteState = {
      data: undefined,
      isError: true,
      error: new ApiError(404, "Note not found"),
      refetch: vi.fn(),
    };
    render(
      <MemoryRouter initialEntries={[`/documents/${rootNote.id}`]}>
        <Routes><Route path="*" element={<><DocumentRoute /><CurrentPath /></>} /></Routes>
      </MemoryRouter>,
    );

    await waitFor(() => expect(screen.getByRole("status", { name: "current path" })).toHaveTextContent("/documents"));
  });

  it("persists the shell open state and hides the open control while visible", async () => {
    window.localStorage.setItem("orbis.document-context.open.workspace-1", "false");
    const actor = userEvent.setup();
    render(
      <MemoryRouter>
        <DocumentShell contextPanel={<div>上下文内容</div>}><div>正文</div></DocumentShell>
      </MemoryRouter>,
    );

    await actor.click(screen.getByRole("button", { name: "打开上下文面板" }));

    expect(screen.getByRole("complementary", { name: "上下文面板" })).toHaveTextContent("上下文内容");
    expect(screen.queryByRole("button", { name: "打开上下文面板" })).not.toBeInTheDocument();
    expect(window.localStorage.getItem("orbis.document-context.open.workspace-1")).toBe("true");

    await actor.click(screen.getByRole("button", { name: "收起上下文面板" }));

    expect(window.localStorage.getItem("orbis.document-context.open.workspace-1")).toBe("false");
  });

  it("renders the notebook's document tree in the main column", async () => {
    const actor = userEvent.setup();
    render(
      <MemoryRouter initialEntries={[`/collections/${rootNote.notebook_id}`]}>
        <Routes><Route path="/collections/:collectionId" element={<NotebookPage />} /></Routes>
      </MemoryRouter>,
    );

    await waitFor(() => expect(screen.getByRole("status", { name: "文档统计" })).toHaveTextContent("2 篇文档"));
    const main = screen.getByRole("region", { name: "主工作区" });
    expect(within(main).getByRole("heading", { name: "关于这个笔记本" })).toBeInTheDocument();
    expect(within(main).queryByRole("button", { name: /收藏|分享/ })).not.toBeInTheDocument();
    expect(within(main).getByRole("button", { name: "新建内容" })).toBeEnabled();
    expect(within(main).queryByRole("button", { name: "导出全部" })).not.toBeInTheDocument();
    await actor.click(within(main).getByRole("button", { name: "笔记本操作" }));
    expect(await screen.findByRole("menuitem", { name: "导出全部" })).toBeEnabled();
    expect(screen.getByRole("menuitem", { name: "导入 Markdown" })).toBeInTheDocument();
    expect(screen.queryByRole("menuitem", { name: "创建文档站点" })).not.toBeInTheDocument();
    await actor.keyboard("{Escape}");
    // The notebook page owns its document list; no shell context panel aside.
    expect(screen.queryByRole("complementary", { name: "上下文面板" })).not.toBeInTheDocument();
    const tree = screen.getByRole("navigation", { name: "文档列表" });
    expect(tree).toHaveTextContent("产品计划");
    expect(within(tree).queryByRole("link", { name: "发布范围" })).not.toBeInTheDocument();
    await actor.click(within(tree).getByRole("button", { name: "展开子目录 产品计划" }));
    expect(within(tree).getByRole("link", { name: "发布范围" })).toBeVisible();
    expect(within(tree).getByRole("link", { name: "产品计划" }).querySelector("time")).toHaveAttribute("datetime", new Date(rootNote.updated_at_ms).toISOString());
  });
  it("retries the original rename UUID and observed version after an uncertain response",async()=>{
    mocks.updateNote.mockRejectedValueOnce(new ApiError(503,"重命名结果尚未确认","DOCUMENT_WRITE_RESULT_UNKNOWN"));
    renderPanel();
    await userEvent.click(screen.getByRole("button",{name:"文档操作 产品计划"}));
    await userEvent.click(await screen.findByRole("menuitem",{name:"重命名"}));
    const dialog=screen.getByRole("dialog",{name:"重命名文档"});
    const title=within(dialog).getByRole("textbox",{name:"文档标题"});
    await userEvent.clear(title);await userEvent.type(title,"新标题");
    await userEvent.click(within(dialog).getByRole("button",{name:"保存"}));
    expect(await screen.findByText(/./, { selector: '[data-slot="toast-title"]' })).toHaveTextContent("重命名结果尚未确认");
    const first=mocks.updateNote.mock.calls[0][0];
    expect(first).toEqual({id:rootNote.id,title:"新标题",expected_version:4,operation_id:expect.any(String)});
    await userEvent.click(within(dialog).getByRole("button",{name:"保存"}));
    await waitFor(()=>expect(mocks.updateNote).toHaveBeenCalledTimes(2));
    expect(mocks.updateNote.mock.calls[1][0]).toEqual(first);
    await waitFor(()=>expect(screen.queryByRole("dialog",{name:"重命名文档"})).not.toBeInTheDocument());
  });

});
