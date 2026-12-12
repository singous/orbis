import type { WorkspaceSidebarConfig } from "../workspace/workspace-sidebar-config";

export const notebookSidebarLayout = {
  id: "notebook-directory",
  titlePlacement: "below-header",
  label: "笔记本目录栏",
  collapseLabel: "收起笔记本目录",
  expandLabel: "展开笔记本目录",
  resizeLabel: "调整笔记本目录宽度",
  preferences: { widthKey: "orbis.notebookDirectoryWidth" },
} satisfies Partial<WorkspaceSidebarConfig>;
