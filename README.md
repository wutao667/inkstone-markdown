# 墨阅 · Inkstone Markdown

一个运行在 Windows 上的本地 Markdown 阅读与编辑工具。支持双击打开 Markdown、阅读与分屏编辑、实时预览、同步滚动和打印，核心功能无需联网。

当前版本：**1.1.6** · Windows 10/11 x64 · Electron + TypeScript + React

## 下载安装

前往 [Releases 下载 Windows 可执行文件](https://github.com/wutao667/inkstone-markdown/releases/latest)。

- **安装版 Setup.exe**：日常使用推荐，安装后直接运行。
- **ZIP 快启版**：不安装，完整解压后运行其中的 `Inkstone Markdown.exe`，请保留同目录的其他文件。
- **单文件 Portable.exe**：双击运行，适合临时分享；每次启动解包运行时，速度稍慢。

下载后无需安装 Node.js 或 Python。发布页附有 SHA256 校验清单。

## 软件截图

实际运行界面：左侧为可调整宽度的目录，中间预览，右侧编辑源码。

![墨阅浅色分屏界面](docs/screenshots/split-light.png)

<details>
<summary>查看深色界面</summary>

![墨阅深色分屏界面](docs/screenshots/split-dark.png)

</details>

## 功能

- **阅读与编辑**：完整阅读界面，或左预览、右源码的分屏界面；编辑后实时更新。
- **内容同步滚动**：根据文档块的源行和两侧实际高度换算滚动位置，适配长段落、图片、表格和代码；可从视图菜单关闭。
- **可收起的目录**：点击标题跳转，拖动目录右边缘调整宽度，拖到很窄时自动隐藏；重新打开恢复上次正常宽度。
- **常用 Markdown 扩展**：表格、任务列表、脚注、代码高亮、提示块、KaTeX 数学公式、Mermaid 图表及经过清洗的 HTML。
- **本地文件操作**：打开、新建、保存、另存为、最近文件；支持从资源管理器拖入 `.md` / `.markdown` 文件。
- **查找与右键菜单**：Ctrl+F 查找；源码支持替换、撤销、重做、剪切、复制、粘贴、删除与全选；阅读区提供复制、全选。
- **打印与 PDF**：使用当前文档内容打印，或通过文件菜单导出 PDF。
- **文档保护**：外部修改冲突提醒、关闭前保存确认、自动草稿及异常退出后的草稿恢复。
- **浅色与深色**：各窗口可保留自己的主题，当前窗口的预览与编辑区保持一致。

安装版可以注册 Markdown 打开方式。安装后在 Windows 中右键文档 → 打开方式 → 选择 Inkstone Markdown，并按需设为默认应用。

## 从源码运行

需要 Windows x64、Node.js **22.12 或更高版本**及 npm。首次安装依赖和打包需要联网；构建后的核心阅读、编辑功能可离线使用。

```powershell
git clone https://github.com/wutao667/inkstone-markdown.git
cd inkstone-markdown
npm ci
npm run build
npm start
```

打开示例文件：

```powershell
npm start -- "examples/快速体验.md"
```

## 生成 EXE

```powershell
npm run dist
```

产物位于 `release/`，版本号由 `package.json` 决定：

| 形式 | 文件示例 | 用法 |
| --- | --- | --- |
| 安装版 | `Inkstone-Markdown-1.1.6-x64-Setup.exe` | 日常使用推荐，安装后直接运行，提供开始菜单和卸载入口 |
| ZIP 快启版 | `Inkstone-Markdown-1.1.6-x64.zip` | 完整解压一次后运行 `Inkstone Markdown.exe`，保留同目录 DLL 和 resources |
| 单文件便携版 | `Inkstone-Markdown-1.1.6-x64-Portable.exe` | 便于单文件分享，每次启动会解包运行时，因此较慢 |

此仓库提交源码与截图，不包含依赖、构建目录或历史安装包。程序目前未签名，Windows 可能显示未知发布者提示。

## 快捷键

| 按键 | 操作 |
| --- | --- |
| Ctrl+N / Ctrl+O | 新建 / 打开 |
| Ctrl+S / Ctrl+Shift+S | 保存 / 另存为 UTF-8 |
| Ctrl+E | 阅读与分屏编辑切换 |
| Ctrl+F / Ctrl+H | 查找 / 源码替换 |
| Ctrl+P | 打印 |
| Ctrl+加号 / 减号 / 0 | 调整 / 重置预览字号 |
| Esc | 关闭查找，或取消正在进行的目录调宽 |
| F11 | 全屏 |

## 项目结构

```text
electron/          桌面窗口、文件操作、原生菜单、打印与隔离桥接
src/               React 界面、Markdown 渲染、CodeMirror 编辑器与滚动同步
installer/         Windows 文件关联及安装器配置
examples/          Markdown 使用示例
tests/             文件操作单元测试与真实 Electron 窗口集成测试
scripts/           打包、截图、图标及性能报告工具
docs/screenshots/  README 使用的实际软件截图
```

## 验证与截图

```powershell
npm test
node tests/smoke.cjs
node tests/search-shortcut.cjs
node tests/scroll-sync.cjs
node tests/context-menu.cjs
node tests/outline-resize.cjs
node tests/multi-window-theme.cjs
```

先执行 `npm run build`。集成测试使用独立临时配置启动真实 Electron，输出存放在被 Git 忽略的 `test-output/` 中；涉及剪贴板的测试会临时操作系统剪贴板。

重新生成本文截图：

```powershell
node scripts/screenshot.cjs
```

额外的 PDF 布局验证脚本 `tests/print-layout.cjs` 需要 Python 和 `pypdf`，可通过 `PYTHON_EXE` 指定 Python 路径。

## 使用边界

- 支持常见 Markdown 语法及上述扩展，不执行文档脚本、MDX 或代码单元，也不承诺所有平台的私有方言。
- 自动识别 UTF-8 及带 BOM 的 UTF-16；GB18030 可从文件菜单按编码重开，保存需另存为 UTF-8。
- 单个文档或本地图片限 20 MB；每篇最多自动渲染 20 个 Mermaid 图表。
- 相对图片以当前文档目录为基准；远程图片默认关闭。打印远程图片前，请将其保存为本地图片，或关闭远程图片后打印占位提示。
- 同步滚动按文档块及高度插值对应，复杂图表内部不保证逐字符对应。
- 任务列表复选框仅展示；修改任务状态请编辑源码。
- 草稿在停止输入约 850ms 后保存，异常退出前最后一小段输入可能尚未保存。
- 用户配置、最近文件与草稿位于 Electron 的本机用户数据目录，卸载默认保留这些数据。

体积与启动优化背景见 [性能与体积优化说明](性能与体积优化说明.md)，版本检查记录见 [验证记录](验证记录.md)。
