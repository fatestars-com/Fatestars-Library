# 贡献指南

## 条目文件

路径：`registry/<category>/<owner>__<repo>.json`，`id` 与文件名一致，`category` 与所在目录一致。

```json
{
  "$schema": "../../schema/component.schema.json",
  "id": "gabrielecirulli__2048",
  "name": "2048",
  "repo": "https://github.com/gabrielecirulli/2048",
  "description": "经典数字合成益智游戏，滑动方块合成 2048。",
  "category": "games",
  "tags": ["puzzle", "casual", "html5"],
  "license": "MIT",
  "track": "commit",
  "status": "active",
  "recipe": {
    "schemaVersion": 1,
    "kind": "static",
    "source": { "type": "source" },
    "output": { "dir": ".", "entry": "index.html" }
  }
}
```

### 字段说明

| 字段 | 说明 |
|---|---|
| `description` | 一句话中文介绍（4–280 字） |
| `tags` | 最多 8 个，小写字母/数字/连字符 |
| `subcategory` | 二级分类，如「图表」或「笔记」 |
| `track` | `release`：跟踪 GitHub Release（默认）；`commit`：跟踪默认分支的最新提交 |
| `status` | `active` / `needs-recipe` / `pending-review` / `deprecated` |
| `meta` | 机器人维护，提交时省略 |

## recipe

recipe 与 Fatestars 桌面端写入每个组件目录的 `fatestars.recipe.json` 完全一致。四种类型：

| kind | 含义 | 关键字段 |
|---|---|---|
| `static` | 构建出静态网页，桌面端用内置静态服务器托管 | `install`、`build`、`output.dir`、`output.entry`、`output.spa` |
| `service` | 需要常驻进程的 Web 服务 | `run.command`、`run.readyPath`、`run.env` |
| `cli` | 命令行工具，作为数据管道中的一个节点 | `cli.command`、`cli.args` |
| `native` | 原生 Windows 程序，画板上显示实时画面，可全屏操作 | `native.exe`、`native.installer` |

`source.type`：

- `source`：`git clone --depth 1` 后执行 `install` 与 `build`；
- `release-asset`：下载最新 Release 中匹配 `source.assetPattern`（通配符）的 Windows 资产，自动校验 GitHub 提供的 SHA-256。优先使用官方便携版 zip；`.msi` / 安装器在桌面端需要用户确认后才会运行。

命令中可以使用占位符 `${PORT}`、`${APP_DIR}`、`${DATA_DIR}`。服务必须只监听 `127.0.0.1`。

### 工具链

桌面端优先使用系统已安装的工具链，否则自动下载便携版到组件目录：Node.js（便携 zip）、Python（通过 uv）、Go（便携 zip）。Rust / Java / .NET 目前需要系统已安装。

## 审核标准

1. 开源且仍在维护（归档项目会被标记）；
2. 在 Windows 上可构建或有官方 Windows 发布；
3. 对画板场景有价值：可视化、工具、内容创作、数据处理、游戏等；
4. 不收录恶意软件、破解工具、侵权内容。

## 认领 `needs-recipe`

在桌面端打开「组件库 → 待认领」，选择一个 issue，让 AI 在本地完成构建；成功后点击「提交」，PR 中会自动带上 `Closes #<issue>`。
