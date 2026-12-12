export const emptyPanelClassName = "empty-panel rounded-[14px] border border-transparent bg-card px-[30px] py-[34px] text-center text-sm text-(--muted-foreground)";

/** 保留边框占位，聚焦时显示轮廓不会挤动内容。 */
export const cardSurfaceClassName = "min-w-0 rounded-lg border border-transparent bg-card";

/** 纹理只绘制在插画底色上。两个宿主已有定位，伪元素不占布局空间。 */
export const illustrationTextureClassName = [
  "isolate bg-origin-border bg-no-repeat",
  "before:pointer-events-none before:absolute before:inset-0 before:-z-10",
  "before:bg-[image:var(--ob-brand-dots)] before:bg-size-[4px_4px] forced-colors:before:hidden",
].join(" ");
