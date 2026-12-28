# 收藏夹置顶与隐藏（Zotero 插件）

给 Zotero 左侧收藏夹树加三件事：**置顶**常用收藏夹、**自定义同级顺序**、**隐藏**不常用收藏夹。
只改变侧边栏的显示顺序和可见性，不修改、不删除任何收藏夹与文献条目；隐藏的收藏夹仍在库里（可在设置页重新显示）。

- 插件 ID：`collectionpins@neosli.github.io`
- 当前版本：1.1.1
- 实测环境：Zotero 10.0.11（Windows）；manifest 声明兼容 7.0.9.999 – 11.0.*
- 安装包：从 [Releases](https://github.com/NeosLi/zotero-collection-pins/releases/latest) 下载 `zotero-collection-pins.xpi`
- 许可：[MIT](LICENSE)

## 功能

- **置顶**：把常用的收藏夹固定在左侧树的顶部，并调整它们之间的先后顺序。
- **自定义排序**：所有收藏夹都能用 ↑/↓ 调整同级顺序——置顶项在置顶项之间排，未置顶项在未置顶项之间排，置顶项始终排在前面。未调整过的收藏夹保持 Zotero 默认的字母顺序，排在已调整过的后面。
- **隐藏**：把不常用的收藏夹（例如旧库恢复出来的备份收藏夹）从侧边栏藏起来；隐藏会连同其子收藏夹一起隐藏，数据不受影响。
- 所有修改立即生效、自动保存；所有设置按收藏夹 key 存于本机 Zotero 偏好设置（`extensions.collectionpins.pins` / `.hidden` / `.order`，均为 JSON 数组），不随 Zotero 账号同步。

## 安装

1. 打开 Zotero → 菜单「工具」→「插件」→ 右上角齿轮 →「Install Plugin From File…」
2. 选择下载到的 `zotero-collection-pins.xpi`
3. 安装完成即生效；如侧边栏没有立刻变化，重启一次 Zotero。请通过插件管理器安装或更新，不要只把 xpi 复制进 `extensions` 目录（Zotero 10 需要插件管理器注册新 ID）。

> 从旧版（ID 为 `collectionpins@beare.local`）切换：先在插件管理器里用上面的方式安装本包，再把列表里那条没有图标的旧「收藏夹置顶与隐藏」移除即可；置顶/排序/隐藏设置按 `extensions.collectionpins.*` 保存，不会丢失。

> 首次安装会写入一次默认值（仅当库中存在对应 key 时）：置顶 `PHA`、`发酵技术`，隐藏 `EndNote旧库恢复`。默认值不存在对应收藏夹时无副作用，可在设置页里随意改。

## 使用

有两种方式，改完立刻刷新左侧树并自动保存：

- **工具栏设置页**：菜单「工具」→「收藏夹置顶与隐藏…」（或右键任意收藏夹 →「收藏夹置顶与隐藏设置…」）。页面上每个收藏夹一行，可勾选「置顶」「隐藏」；**每一行都能用 ↑/↓ 调整同级顺序**（置顶的行在置顶项之间移动，未置顶的行在未置顶项之间移动），「取消全部隐藏」一键恢复。顶部显示统计：共 N 个收藏夹 · 已置顶 x 个 · 已隐藏 y 个。
- **收藏夹右键菜单**（额外追加在原有菜单末尾）：置顶收藏夹 / 取消置顶收藏夹、隐藏此收藏夹、收藏夹置顶与隐藏设置…

### 规则

- 置顶的收藏夹排在**同一父级**列表的最前面，顺序就是设置页里的置顶顺序；其余同级收藏夹按自定义顺序排列（用 ↑/↓ 调出来的顺序，设置页里显示的就是左侧树的顺序）。
- 置顶项和未置顶项互不跨越：置顶永远在未置顶之上；取消置顶后该收藏夹回到未置顶区里它排好的位置。
- 隐藏一个收藏夹后，它和它的子收藏夹一起从侧边栏消失；对应的条目、附件、笔记都不受影响。
- 卸载或禁用插件后侧边栏恢复 Zotero 原状；隐藏过的收藏夹可在设置页逐项取消勾选或「取消全部隐藏」。

## 文件

| 文件 | 作用 |
| --- | --- |
| `manifest.json` | Zotero 7+ 插件清单 |
| `update.json` | 自动更新清单（`update_url` 指向 GitHub 上的该文件） |
| `bootstrap.js` | 入口：启动时加载主脚本、给每个主窗口挂接 |
| `collectionpins.js` | 全部逻辑：偏好读写、置顶/顺序排序、隐藏过滤、树刷新、菜单（拦截树行 `getChildren` 与 `_addSortedRow`） |
| `preferences.xhtml` / `preferences.js` / `pane.css` | 设置页界面 |
| `prefs.js` | 默认偏好声明 |
| `icon.png` | 插件与设置页图标 |
| `LICENSE` | MIT 许可证 |

## 重新打包

把上述顶层源文件压成 zip 后改后缀为 `.xpi`，要求 `manifest.json` 在压缩包根目录。PowerShell 示例：

```powershell
$dir = "path\to\zotero-collection-pins"
$files = "manifest.json","bootstrap.js","collectionpins.js","preferences.xhtml","preferences.js","pane.css","prefs.js","icon.png"
$tmp = Join-Path $env:TEMP "zotero-collection-pins.xpi"
Remove-Item $tmp -ErrorAction SilentlyContinue
Add-Type -AssemblyName System.IO.Compression.FileSystem
$zip = [System.IO.Compression.ZipFile]::Open($tmp, "Create")
foreach ($f in $files) { [void][System.IO.Compression.ZipFileExtensions]::CreateEntryFromFile($zip, (Join-Path $dir $f), $f, "Optimal") }
$zip.Dispose()
Copy-Item $tmp (Join-Path $dir "zotero-collection-pins.xpi") -Force
```

## 版本

- **1.1.1** — 插件 ID 改为 `collectionpins@neosli.github.io`（作者 NeosLi），并补回 `homepage_url` 与 `update_url`（自动更新走仓库根目录的 `update.json`）。从旧版（`collectionpins@beare.local`）切换：先安装本包，再移除插件列表里旧的同名条目；偏好设置按 `extensions.collectionpins.*` 存储，不会丢失。
- **1.1.0** — 未置顶收藏夹也支持用 ↑/↓ 自定义同级顺序；三个偏好项 `.pins` / `.hidden` / `.order`。
- **1.0.0** — 置顶收藏夹、调整置顶顺序、隐藏收藏夹。
