# @orbis/ui

Orbis 的私有源码包。应用直接使用组件子路径，由 Vite 编译，组件包无需单独构建或发布。组件以 shadcn `base-nova` 和 Base UI 为基础，沿用原生组合 API。业务状态和请求恢复由调用方负责。

[Orbis 界面设计规范](docs/styling.md) 说明哪些区域共用背景色、如何区分主次操作，以及卡片在鼠标、键盘和触屏上的表现。组件开发入口 `/__ui` 用于核对实际主题和浮层组合。

```tsx
import { Button } from "@orbis/ui/button";
import { Input } from "@orbis/ui/input";
import { Spinner } from "@orbis/ui/spinner";

<label>名称<Input name="name" /></label>
<Button type="submit" disabled={saving} focusableWhenDisabled={saving} aria-busy={saving}>
  {saving ? <Spinner aria-hidden="true" /> : null}
  {saving ? "保存中" : "保存资料"}
</Button>
```

通过 `@orbis/ui/<component>` 导入。下表按用途列出 [package.json](package.json) 的公开子路径。

| 用途 | 入口 |
| --- | --- |
| 基础样式与图标 | `styles.css`、`cn`、`icons` |
| 操作与工具栏 | `button`、`button-group`、`toolbar`、`toolbar-overflow`、`toggle`、`toggle-group` |
| 输入与选择 | `input`、`input-group`、`search-field`、`textarea`、`field`、`select`、`combobox`、`radio-group`、`checkbox`、`color-picker` |
| 导航与组织 | `tabs`、`pagination`、`breadcrumb`、`collapsible`、`separator` |
| 浮层 | `dialog`、`alert-dialog`、`sheet`、`dropdown-menu`、`popover`、`tooltip`、`portal` |
| 信息与反馈 | `card`、`avatar`、`badge`、`kbd`、`empty`、`inline-alert`、`toast`、`spinner`、`progress`、`skeleton` |

Button 的 `render`、复合 Select/Dialog/Avatar、原生事件和上游类型可直接使用。架构检查禁止重新引入旧 shared 控件适配层。

从 `frontend/` 执行：

- `npm run storybook`：交互文档。
- `npm run test:storybook`：真实 Chromium 中的组件行为与 axe 检查。
- `npm run test:ui`：应用样式、Portal 主题与保存契约。HTTP 使用测试响应，不代替后端 e2e。
- `npm run test:types`：应用和 UI 包公共类型。
- `npm run check:ui`：导入边界、公开入口、Story、CSS 所有权与旧接口退出检查。
- `npm run storybook:build`：静态组件文档。

详见[公共 API](docs/authoring.md)、[浮层](docs/overlays.md)、[表单](docs/forms.md)、[测试](docs/testing.md)、[可访问名称](docs/accessible-names.md)和[依赖维护](docs/dependencies.md)。
