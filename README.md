<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/intro/assets/readme/hero-dark.svg">
    <img src="docs/intro/assets/readme/hero-light.svg" width="100%" alt="Orbis — 记录好想法，连接每一次协作。文档、多维表格与公开文档站。">
  </picture>
</p>

<p align="center">
  <a href="https://github.com/singous/orbis/tree/release/v0.1.2"><img src="https://img.shields.io/badge/branch-release%2Fv0.1.2-23ad83?style=flat-square&amp;labelColor=17332b" alt="封版分支 release/v0.1.2"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-AGPL--3.0-23ad83?style=flat-square&amp;labelColor=17332b" alt="License AGPL-3.0"></a>
  <a href="deploy/README.md"><img src="https://img.shields.io/badge/deploy-Docker_Compose-23ad83?style=flat-square&amp;labelColor=17332b" alt="Docker Compose 部署"></a>
  <a href="cli/README.md"><img src="https://img.shields.io/badge/client-Go_CLI-23ad83?style=flat-square&amp;labelColor=17332b" alt="独立 Go CLI"></a>
</p>

<p align="center">
  <b>从个人记录，到团队协作，再到对外分享。</b><br>
  自托管的文档与知识空间，让内容的整理、编辑和发布在同一处完成。
</p>

<p align="center">
  <a href="#概览">概览</a> ·
  <a href="#功能">功能</a> ·
  <a href="#快速开始">快速开始</a> ·
  <a href="#cli-与-agent">CLI 与 Agent</a> ·
  <a href="#版本动态">版本动态</a> ·
  <a href="#文档导航">文档</a> ·
  <a href="#参与开发">开发</a>
</p>

## 概览

Orbis 将文档、多维表格和随手记放进同一个工作空间。你可以用笔记本和目录整理资料，与团队一起编辑正文、讨论选中的段落，再通过分享链接交付给读者。

<table>
  <tr>
    <td width="33%" valign="top">
      <sub>01 / WRITE</sub><br>
      <b>写下与整理</b><br><br>
      用笔记本和嵌套目录组织文档，在正文中插入表格、图片和附件。
    </td>
    <td width="33%" valign="top">
      <sub>02 / COLLABORATE</sub><br>
      <b>一起完成</b><br><br>
      邀请成员共同编辑，对选中的文字发表评论，随时回看历史版本。
    </td>
    <td width="33%" valign="top">
      <sub>03 / PUBLISH</sub><br>
      <b>分享给读者</b><br><br>
      为文档创建公开链接，读者可以看到最新内容。停止分享时，撤销链接即可。
    </td>
  </tr>
</table>

## 功能

| 场景 | 当前支持 |
| --- | --- |
| **组织知识** | 工作空间、笔记本分组与置顶、嵌套目录、搜索、Markdown 导入导出 |
| **丰富表达** | 块文档、文档大纲、富文本、可拖动列宽的表格、图片与附件、原生画板引用、内容组件 |
| **团队协作** | 成员角色、邮件邀请、文档协同编辑与自动保存、划词评论与回复、历史版本查看与恢复 |
| **随手记录** | 工作空间内个人私有随手记、富文本与附件、标签、搜索、置顶、回收站与本机草稿恢复 |
| **多维表格** | 网格与看板视图、筛选与分组、拖动视图排序、区域选择与复制粘贴、撤销、CSV/Markdown 导出 |
| **原生画板（暂缓开放）** | 已有画板及正文引用仍可用，暂不开放新建入口 |
| **对外分享** | 创建、复制和撤销文档公开链接，访问已发布的文档站 |
| **工具接入** | 公共 API、工作空间范围的 Agent 令牌、独立 CLI、产品 Skill、持久化分块导入 |

旧版正文绘图已退役，不再提供旧编辑器、预览或数据下载。打开可编辑文档时，旧绘图块通过正文保存流程清除；原生画板和正文画板引用使用独立模块。

**0.1.2 分支的开放范围**

文档工具栏提供「分享」和「评论与历史」。只读成员可以查看历史版本，恢复版本需要编辑权限。笔记本、画板和多维表格暂不开放分享入口，画板和多维表格也暂不开放评论与历史面板。文档站导航和表单管理入口仍隐藏，已发布的站点与表单仍可访问。

**分享范围**

公开链接实时展示分享范围内的内容。分享包含子文档时，后续新增或移入的文档也可能对读者可见。已发布的文档站展示发布时的快照。发布时系统会复制私有文件，外部 HTTP(S) 媒体只保留 URL。

## 快速开始

### 自托管

当前封版分支为 [`release/v0.1.2`](https://github.com/singous/orbis/tree/release/v0.1.2)。准备好 Git、Docker Engine 和 Docker Compose V2 后，即可从同一份源码构建三个镜像。宿主机无需安装 Go 或 Node.js。

```bash
git clone --branch release/v0.1.2 --single-branch https://github.com/singous/orbis.git
cd orbis

docker build --target server --build-arg ORBIS_VERSION=0.1.2 -t orbis-server:0.1.2 .
docker build --target frontend --build-arg ORBIS_SOURCE_REVISION="$(git rev-parse HEAD)" -t orbis-frontend:0.1.2 .
docker build --target collaboration -t orbis-collaboration:0.1.2 .

(umask 077; set -C; cat deploy/.env.example > deploy/.env)
```

按 [Compose 部署指南](deploy/README.md#首次安装) 填写 `deploy/.env`：为数据库、登录签名和协同引擎分别生成密钥，设置访问地址，并填入三个镜像的不可变引用。源码试用可通过 `docker image inspect --format '{{.Id}}' IMAGE` 取得本地镜像 ID。

配置完成后，仍在项目根目录执行：

```bash
docker compose --env-file deploy/.env -p orbis -f deploy/compose.yaml up -d --wait db redis
docker compose --env-file deploy/.env -p orbis -f deploy/compose.yaml --profile maintenance run --rm --no-deps migrate
docker compose --env-file deploy/.env -p orbis -f deploy/compose.yaml up -d --wait api web
```

本机试用时，将 `ORBIS_PUBLIC_BASE_URL` 设置为 `http://127.0.0.1:28190`，启动后访问 [初始化页面](http://127.0.0.1:28190/setup) 创建所有者账号。公开部署需按实际域名配置 HTTPS 和 WebSocket 反向代理。

升级已有实例请先阅读 [升级与备份说明](deploy/README.md#已有-go-版本升级与备份)，保留原有配置、密钥和持久化数据。

### CLI 与 Agent

独立 CLI 通过公共 API 访问服务，可用于文档读取、导入导出及结构化写入。产品 Skill 为 Agent 提供操作约定与示例。

```bash
make cli-build
bin/orbis --version
bin/orbis --help
```

从源码构建 CLI 需要 `.go-version` 固定的 Go 工具链。在工作空间的集成设置中生成专用令牌，再按 [CLI 指南](cli/README.md) 配置连接；令牌的权限范围与 Web 中的资源可见性保持一致。

[阅读 CLI 指南 →](cli/README.md) · [查看产品 Skill →](skills/orbis/SKILL.md) · [查看 API 契约 →](api/openapi.json)

## 版本动态

当前封版分支为 [`release/v0.1.2`](https://github.com/singous/orbis/tree/release/v0.1.2)。以下为已发布版本。

### v0.1.1 · 随手记、表格交互与文档体验

新增个人随手记，改进多维表格的双击编辑、右键菜单与拖拽排序，完善正文嵌入、目录定位、首页与操作反馈。已有原生画板和正文引用继续保留，创建入口暂缓开放。

升级前请阅读旧正文绘图退役、暂缓开放入口与数据库迁移说明。

[阅读 0.1.1 版本说明 →](docs/release/v0.1.1.md)

### v0.1.0 · 文档、协作与发布

首个封版版本串联文档整理、多人协作、多维表格和文档站发布，并交付独立 CLI 与自托管部署模板。

> [!NOTE]
> v0.1.0 的封版提交仍有浏览器端到端验收失败待处理。已完成的验证、使用边界和部署入口见 [版本说明](docs/release/v0.1.0.md)。

[阅读 Release Notes →](https://github.com/singous/orbis/releases/tag/release/v0.1.0)

**后续方向**：自定义域名、API 调试台、高级站点模板和 S3 存储适配尚未提供；独立 MCP 服务将在出现实际需求后建立。

## 文档导航

| 你想了解什么 | 文档 |
| --- | --- |
| 安装、配置、升级与备份 | [Docker Compose 部署](deploy/README.md) |
| 本地开发、架构与运行参数 | [开发与运行参考](docs/intro/development.md) |
| 协同引擎与内容恢复 | [协同引擎说明](collaboration/README.md) |
| 命令行与自动化接入 | [CLI](cli/README.md) · [产品 Skill](skills/orbis/SKILL.md) |
| 公共接口与数据格式 | [OpenAPI](api/openapi.json) |
| 历史版本与已知限制 | [v0.1.1 版本说明](docs/release/v0.1.1.md) · [v0.1.0 版本说明](docs/release/v0.1.0.md) |

## 参与开发

后端采用 Go、Gin、GORM 与 PostgreSQL，前端使用 React 和 TypeScript；正文协同采用 Yjs 和独立 Node.js 引擎。CLI 使用独立 Go module，通过公共 API 访问服务。

开发环境需要 `.go-version` 固定的 Go、Node.js 24 和 Docker。工作从 `develop` 分支开始，详细命令见 [本地开发](docs/intro/development.md#本地开发) 与 [验证](docs/intro/development.md#验证)。

问题反馈请提交 [Issue](https://github.com/singous/orbis/issues)，功能与修复通过面向 `develop` 的 PR 评审。

<details>
<summary>原 README 技术章节索引</summary>

<a id="架构与契约"></a>
[架构与契约](docs/intro/development.md#架构与契约)

<a id="本地开发"></a>
[本地开发](docs/intro/development.md#本地开发)

<a id="文件邮件与任务配置"></a>
[文件、邮件与任务配置](docs/intro/development.md#文件邮件与任务配置)

<a id="正文协同与恢复"></a>
[正文协同与恢复](docs/intro/development.md#正文协同与恢复)

<a id="构建与新安装"></a>
[构建与新安装](docs/intro/development.md#构建与新安装)

<a id="数据迁移边界"></a>
[数据迁移边界](docs/intro/development.md#数据迁移边界)

<a id="验证"></a>
[验证](docs/intro/development.md#验证)

</details>

## 许可证

Orbis 使用 [GNU AGPL v3](LICENSE)。
