# Orbis 界面设计规范

以桌面端的查找、写作和协作为主。浅色主题用白色承载内容，黑色突出主操作，蓝色提示当前位置或点缀插画。主按钮保持纯色。移动网页保证内容可读、入口可达、弹窗可关闭。

## 配色与层次

以下色值适用于浅色主题。实现时引用对应的 CSS 变量或 Tailwind 语义类，避免把色值复制到页面组件中。

| 场景 | 浅色主题 | 样式来源 |
| --- | --- | --- |
| 内容区、普通白色面板 | `#FFFFFF` | `--background`、`--card` |
| 标题、主要界面文字、辅助文字 | 主文字 `#101115`，辅助文字 `#606978` | `--foreground`、`--muted-foreground` |
| 侧边导航、菜单栏、「开始」页笔记本列表 | 三处统一为 `#F2F4F7` | `--ob-workspace-rail`、`--ob-workspace-menu`、`--ob-notebook-shelf` 均引用 `--ob-workspace-surface` |
| 主操作 | 黑底 `#000000`，白字 `#FFFFFF` | `--primary`、`--primary-foreground` |
| 「开始」页的「新建分组」 | `#E7EAEF` | `--ob-notebook-create-group` |
| 普通列表行、未选中的导航项和菜单项悬停 | 浅灰 `#F1F2F3` | `--accent` |
| 导航当前项 | 浅蓝底 `#E8EEFB`，蓝色文字或图标 `#1B5DDC` | `--sidebar-accent`、`--sidebar-accent-foreground` |
| 键盘焦点 | `#416FD3` | `--ring`、`focus-ring` |
| 进入单个笔记本后的首页 | 浅灰遮罩 `#F4F5F2`，白色圆角内容面板 `#FFFFFF` | `--ob-document-surface`、`--card` |

「开始」页展示多个笔记本，打开其中一本后进入[笔记本首页](../../../src/features/documents/NotebookHomeLayout.tsx)。两处灰底用途不同。单个笔记本的遮罩铺满可用区域，保留白色内容面板与四周留白。

- **内容分组**优先靠留白、文字层级和底色色差。普通卡片与背景之间、相邻列表项之间尽量不画常驻边框或分割线。表单输入、表格网格、拖放目标和键盘焦点仍需清晰可辨。
- **操作层级**用黑底白字突出「新建笔记本」「保存」「提交」等主要动作。主按钮使用 Button 的 `default` 变体，悬停时略微提亮。并列的「新建分组」使用 `secondary` 变体和书架专用灰底，避免与列表背景混在一起。其他次要操作按场景选择 `secondary`、`outline` 或 `ghost`。
- 普通选项在**指针悬停**时显示浅灰底，移开后恢复。选中态持续可辨，键盘焦点有独立轮廓。保留成功、离线、警告、危险操作等语义色，以及封面、用户自选颜色和内容数据色。

## 「开始」页的笔记本卡片

置顶卡片和普通卡片共用以下反馈。卡面指封面下方的内容区域。封面保留原有颜色、书脊和纹理。仅对有编辑权限的用户显示「更多」。

| 状态 | 卡面与边缘 | 「更多」入口 |
| --- | --- | --- |
| 常态，焦点在卡外且菜单关闭 | 近白色卡面，白色内侧高光和轻微底部阴影 | 支持悬停的设备使用鼠标时隐藏图标，保留占位 |
| 鼠标悬停 | 卡面提亮至纯白，加深底部阴影 | 在原位置显示，按钮带轻微投影 |
| 键盘焦点在卡片内 | 与悬停同样提亮，保留当前控件的焦点提示 | 按 Tab 聚焦「更多」后可用 Enter 打开菜单 |
| 操作菜单已展开 | 指针移入菜单后仍保持提亮 | 保持可见，按 Esc 关闭菜单后焦点回到触发按钮 |
| 触屏或不支持悬停 | 常态也能直接操作 | 始终可见 |

卡片保持原有尺寸和位置。仅背景色与阴影参与 `150ms` 过渡，移出后若焦点仍在卡内或菜单仍展开，则维持提亮。封面、标题和最近文档不随悬停移动。卡片内的文档行沿用普通列表的浅灰悬停色。

| 状态 | 浅色卡面与变量 | 边缘变量与浅色主题的阴影 |
| --- | --- | --- |
| 常态 | `#FCFCFD` · `--ob-notebook-card` | `--ob-notebook-shadow` · `inset 0 0 0 1px #FFFFFFBF, 0 1px 2px #1018280F` |
| 悬停、卡内聚焦、菜单展开 | `#FFFFFF` · `--ob-notebook-card-active` | `--ob-notebook-shadow-active` · `inset 0 0 0 1px #FFFFFF, 0 2px 4px -1px #1018280F, 0 4px 8px -2px #10182814` |

[NotebookCard](../../../src/features/documents/NotebookCard.tsx) 控制卡面和阴影，[DocumentOverviewPage](../../../src/features/documents/DocumentOverviewPage.tsx) 控制操作入口与权限，[NotebookShelfLayout](../../../src/features/documents/NotebookShelfLayout.tsx) 控制书架背景和新建按钮。这组阴影只用于书架卡片，普通列表和正文区域保持平整。

## 蓝色与插画

| 用途 | 色值 | 变量 |
| --- | --- | --- |
| 深蓝 | `#1B5DDC` | `--ob-brand-blue` |
| 亮蓝 | `#4584ED` | `--ob-brand-sky` |
| 浅色高光 | `#CDE3FE` | `--ob-brand-highlight` |

[首页欢迎区](../../../src/features/home/HomePage.tsx) 用 `--ob-home-wash` 把蓝色集中在插画一侧，文字和操作附近保持浅底。[登录页](../../../src/app/LoginPage.tsx) 用 `--ob-auth-showcase-glow` 在插画区形成较大范围的蓝色渐变，表单区独立使用当前主题。两处通过 [illustrationTextureClassName](../../../src/shared/ui/surface-styles.ts) 叠加渐隐的细网点。纹理只用于装饰，不覆盖正文、主按钮或点击目标。

## 组件与主题实现

- **组件层**沿用 shadcn `base-nova` 的组合 API，通过 [UI 主题变量](../src/styles/tokens.css) 定义通用角色。常用类包括 `bg-background`、`text-foreground`、`bg-primary`、`bg-accent` 和 `ring-ring`。优先使用组件的 `variant` 与 `size`，按需用 `@orbis/ui/cn` 组合类名。尺寸见[前端尺寸与交互规范](../../../README.md#ui-尺寸与交互规范)。
- **应用层**在[品牌与业务变量](../../../src/styles/brand-tokens.css)中维护工作区、插画、笔记本、正文、画布、网格和状态色。不要在该文件重定义 `--primary` 等基础角色或其 Tailwind 映射。用户指定的颜色和图表数据色遵循已有数据契约。布局写在所属组件内。全局样式只保留根最小宽度与通知层级，滚动条归入基础层。正文、编辑器、画布和网格样式遵守原有导入边界与根作用域。
- **样式加载**由 [globals.css](../../../src/styles/globals.css) 先导入 Tailwind，再导入一次 `@orbis/ui/styles.css`。扫描 UI 包源码时排除 Story 和测试。[包样式入口](../src/styles/styles.css) 声明 `theme, base, components, utilities` 层级，依次加载主题、可访问性、公共工具类和 ColorPicker 样式。主题导入 `tw-animate-css`、`shadcn/tailwind.css` 和本地 Geist 字体。界面字体优先使用 Geist，中文回退到苹方、微软雅黑等。已有内容可继续使用 Inter。
- **主题作用域**以显式 `data-theme="light|dark"` 为准，未指定时使用 `.light` 或 `.dark`。应用和 Storybook 通过 [theme-scopes.ts](../../../scripts/theme-scopes.ts) 在 PostCSS 阶段处理嵌套作用域，保留选择器、交互状态和媒体条件。两者都停用 PostCSS 前的 Tailwind 内部优化，生产构建仍由 Vite 压缩 CSS。
- **深色与浮层**通过同名变量切换。深色主题主操作用 `#F8FAFC` 浅底和 `#101115` 深字，工作区和卡片分别使用深色表面。独立阅读主题通过 `OverlayScopeProvider` 传给挂载到 `body` 的[浮层](overlays.md)。Base UI 的 `--available-width`、`--available-height`、`--anchor-width`、`--anchor-height`、`--transform-origin` 与 Toast 几何变量由原语维护。
- **可访问性**由 [accessibility.css](../src/styles/accessibility.css) 提供基础焦点回退、系统强制颜色与减少动态效果规则。普通焦点回退在 `base` 层，组件可通过工具类覆盖。[focus-ring](../src/styles/utilities.css) 默认采用 `--ring` 色的 2 px 轮廓和 2 px 偏移。强制颜色模式下使用系统色和可见轮廓，减少动态效果模式下停用过渡和持续动画。居中弹窗的默认最大高度为 `100dvh - 2rem`，长内容允许纵向滚动。

## 验收清单

1. 只改配色或视觉反馈时，用同一份数据和相同视口，对比修改前后元素的位置、尺寸、间距与换行。移除可见边框时可以保留透明占位。页面布局和交互流程保持不变。
2. 参照[首页浏览器测试](../../../tests/ui-browser/home/layout.spec.ts)，核对主按钮、白色内容区和浅灰悬停。检查普通行、已选项和键盘焦点能否区分。
3. 参照[笔记本列表浏览器测试](../../../tests/ui-browser/documents/layout.spec.ts)，核对三处灰底、两种新建按钮，以及卡片的常态、悬停、移出、聚焦和菜单展开。打开一本笔记本，确认浅灰遮罩和白色面板仍在。
4. 桌面端检查明暗主题、键盘、鼠标、强制颜色和减少动态效果。窄屏用触控方式确认「更多」可达，弹窗可关闭。具体命令与视觉基线见[测试规范](testing.md)。
