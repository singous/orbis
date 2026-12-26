# Orbis 界面设计规范

以桌面端的查找、写作和协作为主。浅色主题用白色承载内容，黑色突出主操作，蓝色点缀 Chip、标签、图标和插画。移动网页保证内容可读、入口可达、弹窗可关闭。

## 配色与层次

按控件的用途选样式。同类控件跨页面复用同一变体。下表列出浅色主题的参考值，页面使用组件或语义类，色值由主题统一维护。

| 场景 | 浅色主题 | 样式来源 |
| --- | --- | --- |
| 内容区、普通面板 | 纯白 `#FFFFFF` | `--background`、`--card` |
| 正文与辅助文字 | 主文字 `#101115`，辅助文字 `#606978` | `--foreground`、`--muted-foreground` |
| 侧边导航、菜单栏、「开始」页笔记本列表、笔记本首页外层和随手记工作区 | 统一为 `#F2F4F7` | `--ob-workspace-rail`、`--ob-workspace-menu`、`--ob-notebook-shelf`、`--ob-document-surface` 均引用 `--ob-workspace-surface` |
| 实色按钮（主操作） | 黑底 `#000000`，白字 `#FFFFFF` | `Button` 默认变体，`--primary`、`--primary-foreground` |
| 浅色按钮（次要操作） | 灰底 `#E7EAEF`，深色文字 `#22252C` | `Button variant="secondary"`，`--secondary`、`--secondary-foreground` |
| 亮色按钮 | 白底 `#FFFFFF`，细边 `#DCDFE3`，轻阴影 | `Button variant="bright"`，`--card`、`--input` |
| 普通列表行、未选中的导航项和菜单项悬停 | 浅灰 `#F2F4F7` | `--accent` |
| 信息型 Chip、标签和局部强调 | 浅蓝底 `#E8EEFB`，蓝色文字或图标 `#1B5DDC` | `Badge variant="info"`，`--info`、`--info-foreground` |
| 当前导航项 | 沿用信息色 | `--sidebar-accent`、`--sidebar-accent-foreground` |
| 键盘焦点 | `#416FD3` | `--ring`、`focus-ring` |
| 带卡片边缘的内容面板 | 常态和悬停均为纯白 `#FFFFFF` | `Card appearance="panel"`、`--card` |

- **内容分组**优先靠留白、文字层级和底色色差。减少卡片边框和相邻列表项之间的分割线。表单输入、表格网格、拖放目标和键盘焦点仍需清晰可辨。
- **输入焦点**　普通表单使用默认 `Input` 和 `Textarea`，保留焦点边框和校验提示。文档标题、单元格和由外层统一提示焦点的组合控件使用 `variant="embedded"`。内层仅显示光标，外层提供可见的焦点提示，系统强制颜色模式保留轮廓。
- **蓝色点缀**适合分类标签、角色标识、图标和选中提示。静态标签用 `Badge`，可筛选的 Chip 用 `Toggle` 或 `ToggleGroup` 表达选中状态。普通选项悬停用浅灰，选中后持续可辨。保留成功、警告、危险操作等语义色，以及封面和用户自选颜色。

## 按钮外观与图标

先按操作层级选择底色，再决定文字和图标的组合。三类常用按钮共用 [Button](../src/button/index.tsx) 的尺寸、键盘和禁用行为。

| 外观 | 变体 | 浅色主题中的用途 |
| --- | --- | --- |
| 浅色 | `secondary` | 灰底，与主操作并列的次要操作，例如「新建分组」 |
| 亮色 | `bright` | 白底、细边、轻阴影，在灰底上保留清晰轮廓，例如侧栏的创建加号 |
| 实色 | `default` | 使用主题主色及其对比文字，当前主操作为黑底白字，例如「新建」「保存」 |

- 前置图标用 `startIcon`，后置图标用 `endIcon`，可单独使用或同时设置。图标用于修饰，文字提供按钮名称。书架上的新建按钮共用一套间距。笔记本封面页头的「新建」和「更多」沿用 34 px，尺寸由 [notebookHeaderActions](../../../src/features/documents/document-layout.ts) 统一维护。
- 纯图标按钮使用 `size="icon"` 或对应尺寸，图标直接作为子元素。用 `aria-label` 或 `aria-labelledby` 指明动作，例如「创建内容」。
- 行内操作和工具栏可用 `ghost`，普通描边用 `outline`，危险操作用 `destructive`，文字链接样式用 `link`。保留已有语义和权限。组合示例见 [Button Stories](../src/button/index.stories.tsx)。
- 相邻的独立操作使用 [ButtonGroup](../src/button-group/index.stories.tsx) 的 `variant="joined"`，直接放入文字或图标按钮。组内共用圆角底，按钮之间用短竖线分隔，各自保留键盘焦点。提交等主操作放在组外。

## 工作区导航

桌面端应用导航从顶部开始排列。侧栏开关以固定的应用导航栏为定位基准。Logo、侧栏开关、创建加号和笔记本面包屑的中心保持在同一水平线上。按下、收起、展开和调整侧栏宽度时，图标始终停在原位。图标为 16 px，按钮为 20 px，点击区域为 24 px。展开和收起只改变可用宽度，右侧内容不额外增加顶部留白。窄屏抽屉保留关闭按钮的空间。

[业务板块](../../../src/features/workspace/BusinessRail.tsx)用一整条白色圆角底包住「首页」「文档」和按需出现的「常用」，边缘使用淡灰细线。「首页」排在「文档」之前，仅在首页高亮。桌面端白色底宽 44 px，按钮为 36 × 36 px，图标为 18 px，间距与四周内边距均为 4 px。Logo 为 26 px，头像为 28 px。窄屏抽屉中的按钮保持 44 × 44 px。只显示图标，首页使用房屋图标。按钮保留可访问名称，悬停或键盘聚焦时在右侧显示 Tooltip。常用笔记本面板展开时收起提示。高度由菜单项数量决定，Logo 和头像保持独立。侧栏目录标题只显示笔记本名称，保留链接和长标题截断。侧栏顶部使用亮色加号，返回「我的文档」的链接放在右侧面包屑中。面包屑只保留层级之间的分隔符。菜单项悬停时用浅灰底，在同色侧栏上通过文字和行内操作提示当前目标，选中态与键盘焦点独立呈现。

功能菜单由[板块配置](../../../src/features/workspace/workspace-areas.ts)决定。桌面端首页仅保留 60 px 的应用导航，加载期间也不预留功能菜单、开关或拖宽手柄。文档板块显示「开始」「随手记」「最近编辑」等入口。进入笔记本时，功能菜单切换为该笔记本的目录。文档与搜索共用原来的文档栏宽度，设置、站点和笔记本目录分别记忆宽度。功能未开放时，启动占位和实际页面都不保留该菜单。当前项在悬停、展开菜单和焦点返回时持续显示蓝色提示。

[工作区搜索](../../../src/features/search/GlobalSearchPalette.tsx)以单一输入区显示关键词，聚焦时用蓝色搜索图标和光标提示位置，保留系统高对比度下的焦点轮廓。搜索类型使用可移除的蓝色标签。选中类型后隐藏命令前缀，输入框清空时用退格键移除类型。结果在输入区下方展开并独立滚动，避免弹窗随结果条数上下跳动。仅在有选项时展示方向键与 Enter 提示。

[随手记](../../../src/features/quick-notes/QuickNotesPage.tsx)的灰底覆盖整个工作区，包括内容下方和宽屏两侧的留白。快速记录与历史记录卡片沿用交互卡片样式。首页内嵌的快速记录沿用首页背景。编辑器空闲时省略可见范围和快捷键说明，保留草稿、保存结果和失败反馈。仍可用 ⌘ / Ctrl + Enter 提交。

「开始」「最近编辑」「随手记」「回收站」共用[文档列边距](../../../src/shared/ui/PageContainer.tsx)。宽屏使用对称的滚动条留白，切换长短列表时保持标题对齐。

随手记根据主工作区的可用宽度切换布局。达到 `--container-ob-notes`（849 px）时使用双栏，历史记录卡片在独立区域滚动。「加载更多」跟随卡片，页面标题、左侧编辑器、搜索、排序和标签筛选保持原位。窄屏单栏沿用页面滚动。排序箭头紧跟选中文字，回收站用图标加文字的按钮切换。

标签筛选用 [`ToggleGroup variant="filter"`](../src/toggle-group/index.stories.tsx)。图标、名称和数量同行，常态用灰字，选中时图标和文字变蓝，悬停时显示浅灰色圆角底。长标签可以换行，保留方向键、空格键和 `aria-pressed` 选中语义。列表和卡片视图切换也使用蓝色选中图标，普通悬停保持中性色。回收站采用标签接口的 `deleted_count`，只展示「全部」及实际有记录的标签。删除当前筛选的标签后保留关键词和排序。恢复某个标签下的最后一条记录后，选中项回到「全部」。

[笔记本首页](../../../src/features/documents/NotebookHomeLayout.tsx)的封面图标和加载占位保持正方形，桌面端边长 64 px，窄屏为 44 px。白色内容面板与外层灰底通过卡片阴影区分。[脑图](../../../src/features/documents/NotebookMindMap.tsx)默认在标签栏与底部工具之间居中。使用说明固定在面板左下角，缩放与重置固定在右下角。展开、缩放和拖动只影响画布内部，重置后以 100% 居中。窄屏允许底部操作换行。

## 交互卡片

呈现独立资源、记录或操作区的卡片统一使用 [`@orbis/ui/card`](../src/card/index.tsx)。[笔记本](../../../src/features/documents/NotebookCard.tsx)、[随手记](../../../src/features/quick-notes/QuickNotesPage.tsx)、[站点资源](../../../src/shared/ui/workbench-styles.ts)和[看板记录](../../../src/features/data-tables/TableBoard.tsx)共用以下反馈。普通列表行和卡内的文档行只需浅灰悬停，正文与普通面板保持平整。

| 状态 | 浅色卡面与变量 | 边缘与阴影 |
| --- | --- | --- |
| 常态 | 近白 `#FCFCFD` · `--card-surface` | 白色内侧高光和轻微底部阴影 · `--card-shadow` |
| 悬停、卡内聚焦、操作菜单展开 | 纯白 `#FFFFFF` · `--card-surface-active` | 高光更清晰，底部阴影加深 · `--card-shadow-active` |

- **卡面**使用 `Card`，通过 `render` 保留文章等原有语义。已有链接、按钮或拖拽节点可直接复用 `cardVariants()`。需要保留纯白内容底色的面板用 `appearance="panel"`，整面封面用 `appearance="artwork"` 保留底图、书脊和纹理。这两种外观都只改变阴影。
- **动效**只对背景色和阴影做 150 ms 过渡。卡片、标题和操作入口保持原位，尺寸不变。移出后，若焦点仍在卡内或操作菜单仍展开，继续保持提亮。阴影参数统一维护在[主题变量](../src/styles/tokens.css)中。
- **操作入口**按权限和业务需要显示。以笔记本的「更多」为例，有编辑权限时，鼠标悬停或键盘聚焦即可在预留位置显示。打开菜单后保持可见，按 Esc 关闭后焦点回到触发按钮。触屏上始终可见。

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
- **样式加载**由 [globals.css](../../../src/styles/globals.css) 先导入 Tailwind，再导入一次 `@orbis/ui/styles.css`。扫描 UI 包源码时排除 Story 和测试。[包样式入口](../src/styles/styles.css) 声明 `theme, base, components, utilities` 层级，依次加载主题、可访问性、公共工具类和 ColorPicker 样式。主题导入 `tw-animate-css`、`shadcn/tailwind.css` 和 Geist。界面与文档标题栏使用 Geist。仅编辑器正文及其加载预览中的英文、数字和半角标点使用本地 JetBrains Mono，中文和全角标点沿用系统中文字体。
- **主题作用域**以显式 `data-theme="light|dark"` 为准，未指定时使用 `.light` 或 `.dark`。应用和 Storybook 通过 [theme-scopes.ts](../../../scripts/theme-scopes.ts) 在 PostCSS 阶段处理嵌套作用域，保留选择器、交互状态和媒体条件。两者都停用 PostCSS 前的 Tailwind 内部优化，生产构建仍由 Vite 压缩 CSS。
- **深色与浮层**通过同名变量切换。深色主题主操作用 `#F8FAFC` 浅底和 `#101115` 深字，工作区和卡片分别使用深色表面。独立阅读主题通过 `OverlayScopeProvider` 传给挂载到 `body` 的[浮层](overlays.md)。Base UI 的 `--available-width`、`--available-height`、`--anchor-width`、`--anchor-height`、`--transform-origin` 与 Toast 几何变量由原语维护。
- **可访问性**由 [accessibility.css](../src/styles/accessibility.css) 提供基础焦点回退、系统强制颜色与减少动态效果规则。普通焦点回退在 `base` 层，组件可通过工具类覆盖。[focus-ring](../src/styles/utilities.css) 默认采用 `--ring` 色的 2 px 轮廓和 2 px 偏移。强制颜色模式下使用系统色和可见轮廓，减少动态效果模式下停用过渡和持续动画。居中弹窗的默认最大高度为 `100dvh - 2rem`，长内容允许纵向滚动。

## 验收清单

1. 只改配色或视觉反馈时，用同一份数据和相同视口核对位置、尺寸、间距和换行。移除可见边框时可以保留透明占位。
2. 对照[组件示例](../src/card/index.stories.tsx)、[首页](../../../tests/ui-browser/home/layout.spec.ts)、[随手记](../../../tests/ui-browser/quick-notes/layout.spec.ts)和[笔记本列表](../../../tests/ui-browser/documents/layout.spec.ts)，跨页面核对三类按钮、蓝色标签和卡片。检查前置、后置、双侧和纯图标四种组合，确认按钮名称和焦点可辨。分别检查常态、悬停、移出、聚焦和菜单展开。封面颜色和纹理保持不变。
3. 核对工作区灰底、业务板块白色圆角底和笔记本首页面板。切换脑图后，核对缩放、展开、拖动和重置时的居中及底部控件位置。反复切换[侧栏](../../../tests/ui-browser/workspace/layout.spec.ts)，确认开关与 Logo 中心对齐，指针无需挪动即可再次点击，右侧标题和操作区不下移。
4. 桌面端检查明暗主题、键盘、鼠标、强制颜色和减少动态效果。窄屏用触控方式确认「更多」可达，弹窗可关闭。具体命令与视觉基线见[测试规范](testing.md)。
