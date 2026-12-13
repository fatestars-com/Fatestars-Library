# Fatestars-Library

Fatestars 组件库由社区维护。桌面端读取项目的构建配方（recipe），把项目构建成画板组件，并跟踪上游更新。

标记为 `needs-recipe` 的条目仍需补充配方。Windows 试构建成功并由索引任务记录结果后，组件才会显示「已验证」。试构建会执行上游代码，请在隔离环境内运行。

- 桌面端读取的是根目录的 [`index.json`](index.json)（由机器人自动生成，请勿手改）。
- 每个项目一个文件：`registry/<分类>/<owner>__<repo>.json`，格式见 [`schema/component.schema.json`](schema/component.schema.json)。

## 分类

| id | 名称 |
|---|---|
| `productivity` | 效率工具 |
| `docs-knowledge` | 文档与知识 |
| `data-viz` | 数据与可视化 |
| `dev-tools` | 开发工具 |
| `ai-agents` | AI 与智能体 |
| `design-creative` | 设计与创意 |
| `media-entertainment` | 媒体与娱乐 |
| `games` | 游戏 |
| `system-network` | 系统与网络 |
| `education` | 教育与学习 |

## 如何推荐一个项目

任选其一：

1. **在桌面端提交（推荐）**：在画板上让 AI 把仓库构建成组件，确认能用后，在组件菜单里点「提交到组件库」。登录 GitHub 后会自动 fork 并创建 PR；未登录时会打开预填好的 issue 表单。
2. **提交 issue**：使用 [推荐组件](../../issues/new?template=submit-component.yml) 表单。只填仓库地址也可以，机器人会打上 `needs-recipe` 标签，等待社区成员认领。
3. **直接提交 PR**：按 [CONTRIBUTING.md](CONTRIBUTING.md) 新增一个条目文件。

## 自动化

| 工作流 | 触发 | 作用 |
|---|---|---|
| `validate.yml` | PR | 校验 schema、文件位置、重复登记、仓库元数据；在 `windows-latest` 上按 recipe 试构建 |
| `index.yml` | 合并到 main | 对改动的条目重新试构建，结果写入 `status/verified.json`，重建 `index.json` |
| `refresh.yml` | 每天 | 刷新星标、最新版本、归档状态 |
| `issue-to-pr.yml` | issue | 带 recipe 的推荐自动转 PR；只有链接的推荐标记为待认领 |

仓库内的自动化**不调用任何 AI**，只做确定性的校验与试构建；配方由提交者在桌面端用本地智能体生成并验证。

## 首次部署（维护者）

1. 将本目录推送到 `https://github.com/fatestars-com/Fatestars-Library` 的 `main` 分支。
2. Settings → Actions → General：Workflow permissions 选择 **Read and write**，并勾选 **Allow GitHub Actions to create and approve pull requests**。
3. 创建标签 `submission`、`needs-recipe`（工作流也会自动创建 `needs-recipe`）。
4. 在 `fatestars-com` 组织下创建一个 OAuth App 并启用 **Device Flow**，把 Client ID 配置到桌面端（环境变量 `FATESTARS_GITHUB_CLIENT_ID` 或组件库设置）。
5. 手动运行一次「重建索引」工作流并勾选「重新试构建全部条目」，生成首批 `verified` 标记。

## 本地命令

```bash
node scripts/validate.mjs            # 校验全部条目
node scripts/validate.mjs --remote registry/games/gabrielecirulli__2048.json
node scripts/build-index.mjs         # 重新生成 index.json
pwsh scripts/trial-build.ps1 -Entries registry/games/gabrielecirulli__2048.json
```

## 许可

清单与脚本采用 MIT 许可。各条目指向的项目遵循其各自的开源许可证。
