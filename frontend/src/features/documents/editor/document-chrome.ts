/** Documents and sheets share the same responsive location and action row. */
export const documentHeaderActionsClassName = "document-header-actions flex items-center gap-2 max-[768px]:gap-1 [&>.is-saved]:bg-transparent [&>.is-saved]:px-0 [&>.is-saved]:font-medium";
export const documentHeaderDividerClassName = "document-header-divider mr-[3px] h-4 data-vertical:self-center max-[768px]:hidden";
export const documentCommentTriggerClassName = "document-comment-trigger max-[768px]:w-7 max-[768px]:px-0 max-[768px]:[&>span]:hidden";

/** 未固定大纲时，条纹和预览共用零宽轨道，不影响正文排版。 */
export const editorLayoutClassName = [
  "editor-layout @container/editor-layout relative grid min-h-full min-w-0 items-start overflow-x-clip",
  "grid-cols-[auto_minmax(0,1fr)_auto]",
].join(" ");

/** 正文在左侧大纲与右侧评论之间居中，末尾留出滚动余量。 */
export const editorCanvasClassName = [
  "editor-canvas w-full max-w-(--editor-canvas-max-width) justify-self-center bg-transparent pt-2 min-[1025px]:pt-10",
  "[--editor-body-width:760px] [--editor-canvas-max-width:calc(var(--editor-body-width)+2*var(--editor-content-gutter))]",
  "in-[.editor-layout]:col-start-2 in-[.editor-layout]:row-start-1 in-[.editor-layout]:pb-24 max-[1024px]:in-[.editor-layout]:pt-9 max-[1024px]:in-[.editor-layout]:pb-16",
  // 双栏紧凑时留白随正文列宽缩小，避免在编辑器祖先节点切换样式属性。
  "@min-[972px]/editor-layout:@max-[1140px]/editor-layout:[--editor-content-gutter:clamp(36px,100%_-_600px,48px)]",
  "[--editor-content-gutter:calc(2*var(--ob-control-height-sm)+.75rem)] min-[1025px]:[--editor-content-gutter:48px] pointer-coarse:[--editor-content-gutter:calc(2*var(--ob-control-height-touch)+.75rem)]",
  "[&>:not(.editor-title)]:mx-(--editor-content-gutter) max-[1024px]:pt-6 max-[1024px]:pb-16 max-[641px]:pb-[52px] max-[641px]:[&>:not(.editor-title)]:mx-5 [@media(max-width:640px)]:[&:has(.orbis-tiptap)>:not(.editor-title)]:ml-(--editor-content-gutter) [@media(max-width:640px)]:[&:has(.orbis-tiptap)>.editor-title]:pl-(--editor-content-gutter)",
].join(" ");
export const editorTitleClassName = "editor-title h-[42px] py-0 w-full font-semibold text-(--ob-document-heading-ink) tracking-normal text-[30px] md:text-[30px] leading-[42px] px-(--editor-content-gutter) max-[641px]:px-5";
