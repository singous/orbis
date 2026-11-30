import "./palette.css";
/** Sheet 工具、设置与表单共享的紧凑操作节奏；具体布局由调用 owner 覆盖。 */
export const sheetActionClassName = "sheet-action shrink-0";

export const sheetMenuClassName = "sheet-menu flex flex-col gap-0.5 [&_kbd]:ml-auto";
export const sheetMenuActionClassName = `${sheetActionClassName} w-full justify-start text-left`;
export const sheetSettingRowClassName = "sheet-setting-row flex items-center gap-2 [&>label]:flex [&>label]:flex-1 [&>label]:items-center [&>label]:gap-2 [&>select]:flex-1 [&>[data-slot=select-trigger]]:min-w-0 [&>[data-slot=select-trigger]]:flex-1 pointer-coarse:[&>label]:min-h-(--ob-control-height-touch)";
export const sheetCheckClassName = "flex items-center gap-2 text-sm pointer-coarse:min-h-(--ob-control-height-touch)";
export const sheetMutedClassName = "text-[12px] text-(--muted-foreground)";
export const sheetPopoverClassName = "sheet-popover sheet-data-theme gap-0 w-62 max-w-[calc(100vw-16px)] max-h-(--available-height) overflow-auto overscroll-contain rounded-[12px] border border-border bg-card p-2 text-sm leading-5 text-foreground [box-shadow:var(--shadow-lg)] duration-0 data-open:animate-none data-closed:animate-none [&_input[type=checkbox]]:size-4 [&_input[type=checkbox]]:shrink-0 [&_input[type=checkbox]]:accent-primary pointer-coarse:[&_input:not([type=checkbox],[type=radio],[type=range],.sheet-form-title)]:text-[16px] pointer-coarse:[&_textarea]:text-[16px]";

export const sheetWorkspaceClassName = "sheet-workspace sheet-data-theme [--ob-sheet-grid-border:var(--border)] in-[.workspace-shell]:[--ob-sheet-grid-border:var(--border)] flex min-h-0 flex-1 flex-col overflow-hidden bg-card text-sm leading-5 text-foreground [.embed-content>&]:h-full [.embed-content>&]:min-h-0 in-[.workspace-shell]:[--ob-sheet-chrome-border:var(--ob-sheet-workspace-chrome-border)] [&_input:is([type=checkbox],[type=radio])]:size-4 [&_input:is([type=checkbox],[type=radio])]:shrink-0 [&_input:is([type=checkbox],[type=radio])]:accent-primary pointer-coarse:[&_input:not([type=checkbox],[type=radio],[type=range],.sheet-form-title)]:text-[16px] pointer-coarse:[&_textarea]:text-[16px]";
export const sheetTabClassName = "sheet-tab relative flex items-center whitespace-nowrap rounded-t-[12px] border border-b-0 border-transparent px-3 py-1 [&+.sheet-tab]:before:absolute [&+.sheet-tab]:before:top-1/2 [&+.sheet-tab]:before:left-0 [&+.sheet-tab]:before:h-[18px] [&+.sheet-tab]:before:w-px [&+.sheet-tab]:before:-translate-y-1/2 [&+.sheet-tab]:before:bg-border in-[.workspace-shell]:[&+.sheet-tab]:before:bg-border [&+.sheet-tab]:before:content-['']";
export const sheetEmbedClassName = "sheet-embed sheet-data-theme my-5 rounded-[12px] border border-border bg-card p-4 text-sm leading-5 text-foreground";
export const sheetStatusBarClassName = "flex min-h-9 shrink-0 items-center gap-3 border-t border-t-border in-[.workspace-shell]:border-t-border px-5 text-[12px] text-(--muted-foreground) [&>button]:ml-auto";
