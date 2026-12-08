# Riptide · 激流启动器

一款现代化、开源的 Minecraft Java 版第三方启动器。功能布局参考 **PCL2（Plain Craft Launcher 2）** 的使用习惯，视觉与交互参考 **美西螈启动器（Axolotl Launcher）**。前身是 Tide Launcher（潮汐启动器），从 v0.3 起更名为 **Riptide**。

> 当前版本 **0.4.3**｜技术栈：Electron + React 19 + TypeScript + Vite。主进程负责下载、校验、Java、进程与实例管理，渲染进程只通过类型安全的 IPC 调用。

![主页](docs/screenshot-home.png)

| 实例 | 实例详情 |
| --- | --- |
| ![实例](docs/screenshot-instances.png) | ![实例详情](docs/screenshot-instance.png) |
| **官方更新日志** | **资源中心（Modrinth + CurseForge）** |
| ![更新日志](docs/screenshot-changelog.png) | ![资源](docs/screenshot-content.png) |
| **发现（自定义常用网站）** | **AI 助手（多服务商）** |
| ![发现](docs/screenshot-discover.png) | ![AI 助手](docs/screenshot-assistant.png) |
| **自定义启动界面** | **实例截图** |
| ![自定义启动界面](docs/screenshot-boot.png) | ![截图](docs/screenshot-shots.png) |

## v0.2 新增

### 1. 实例：条带列表 + 完整详情页
- 实例列表改为**条带状**：图标、加载器、版本、模组数、占用空间、上次启动、游玩时长一目了然。
- 点击进入**实例详情页**（不再是小弹窗）：
  - **概览与设置**：运行信息、快速统计，可直接修改名称、内存、Java、窗口、JVM/游戏参数并保存。
  - **官方更新**：读取 Mojang 官方补丁说明（launchercontent API），按「新增内容 / 生物 / 方块…」分节展示该版本的更新列表，并附 Wiki 入口。
  - **文件**：列出**版本目录**与**游戏目录**的文件夹与大小，点击即可打开。
  - **截图**：读取 `screenshots` 目录生成缩略图墙，支持大图预览。
  - 顶部固定 **一键打开版本文件夹** / 打开游戏目录 / 崩溃分析 / 启动游戏。

### 2. 「模组」改为「资源」：不止模组
- 导航与页面统一更名为 **资源**，包含 **模组 / 资源包 / 光影 / 整合包** 四类。
- 同时接入 **Modrinth** 与 **CurseForge**（通过 MCIM 镜像，无需 API Key）。
- 支持 **Modrinth 整合包（.mrpack）一键安装**：自动解析 `modrinth.index.json`，安装对应游戏版本与加载器，下载全部内容文件，再覆盖 `overrides` 并创建实例。
- 本地已安装列表支持启用/禁用/删除，并自动解析模组元数据。

### 3. 发现：自定义常用网站
- 内置 Minecraft Wiki、NameMC、CurseForge、Modrinth、Chunkbase、LittleSkin、PCL2、美西螈等入口。
- **可自由添加、编辑、删除书签**（名称、网址、描述、图标、颜色），配置保存在本地。
- 快捷入口：查看当前账号 NameMC 页面、Wiki 搜索、服务器状态查询、种子地图。

### 4. 内置 AI 助手（DeepSeek / Kimi / 自定义）
- **服务商**：内置 DeepSeek 与 Kimi；GPT / GLM / Claude / Grok 等其他服务商统一用「自定义」填写接口（OpenAI 兼容或 Anthropic 协议），Key 分开保存、切换自动带出。
- **API 模式**：支持 OpenAI 兼容（DeepSeek / Kimi / GLM / GPT / Grok）与 Anthropic Messages（Claude）两种协议，流式输出、温度、系统提示词、连接测试与模型列表。
- **网页版模式**：每个服务商使用独立的 `<webview>` 与登录态（`persist:ai-<id>`），未配置 Key 时直接网页登录，也可一键在浏览器打开；部分站点可能限制内嵌浏览器。
- 配置入口：「AI 助手 → 配置」，可修改接口地址、模型、协议（自定义接口）与提示词。

### 5. 实验室（暂缓）
- 皮肤编辑器、种子地图、投影工坊、数据包/配方编辑器、MCA 地形编辑已完成原型验证，但按计划在 0.2.1 中**暂时移出界面**，后续版本再回归；相关低层模块已一并移除，保持代码整洁。

## 功能总览

- **实例**：自动扫描本机 `.minecraft`（PCL / HMCL / 官方目录），导入版本并建立实例；独立游戏目录、图标、收藏、复制、删除；列表行内可直接删除实例（可选是否连带删除启动器创建的独立游戏目录）。
- **资源**：Modrinth / CurseForge 的模组、资源包、光影与整合包；可切换是否锁定实例游戏版本，解锁后可跨版本浏览（安装时仍按实例版本适配文件）。
- **下载**：原版安装（版本 JSON → 客户端 JAR → 依赖库 → 资源索引 → 全部资源对象，SHA1 校验、并发、自动换源）；Fabric / Quilt / Forge / NeoForge。
- **启动**：`inheritsFrom` 合并、`rules` 求值、参数占位符、原生库解压、Log4j、Aikar GC、Forge 1.17+ BootstrapLauncher 模块路径。
- **账号**：离线、微软正版（设备代码流 / 内置公开 ID 的网页登录）、外置登录（authlib-injector / LittleSkin）。
- **Java**：自动扫描与版本匹配，支持 Adoptium 下载。
- **日志**：实时启动日志、崩溃分析（9 类常见原因）。
- **AI 助手**：内置 DeepSeek / Kimi 与自定义接口，API（OpenAI 兼容 + Anthropic）与网页登录两种模式，Key 分服务商保存。
- **外观**：自定义启动界面（可选本地图片或视频，全屏展示、ESC 或点击跳过）、玻璃拟态、主题色/背景图/模糊、深色浅色、自定义标题栏。

## 实测结果

| 项目 | 结果 |
| --- | --- |
| 原版 1.12.2（Java 8 / LWJGL 2） | ✅ 进入游戏，`Sound engine started` |
| 原版 1.21.4（Java 21） | ✅ 进入游戏 |
| Fabric 1.21.4 + Loader 0.16.9 | ✅ 进入游戏 |
| Forge 1.20.1 + 47.3.0（官方安装器） | ✅ 进入游戏 |
| 全新安装 1.12.2（1340 文件 / 174 MB） | ✅ 约 60 秒完成 |
| CurseForge 资源包搜索与安装 | ✅ 45 个结果，成功下载 `Faithful 32x` |
| Modrinth 整合包安装 + 启动 | ✅「Vanilla Perfected 1.21.4」70 个模组，启动耗时 39.6s 进入主界面 |
| 官方更新日志 | ✅ 1.21.4 / 26.3 各解析出 40 个章节、完整条目 |

## 技术说明

- **下载源**：元数据（版本清单/JSON）走 BMCLAPI 镜像；依赖库、资源、日志配置优先直连 Mojang CDN，失败自动回退镜像与 Maven Central（阿里云）。
- **更新日志**：`launchercontent.mojang.com/v2/javaPatchNotes.json`，正文 HTML 转为结构化章节（兼容 Mojang 不闭合的 `<li>`）。
- **CurseForge**：`mod.mcimirror.top/curseforge/v1` 镜像，按游戏版本与加载器筛选文件。
- **整合包**：解析 `.mrpack` → 安装依赖版本/加载器 → 下载 `files[]` → 复制 `overrides`。
- **AI**：主进程流式请求并转发 SSE token，渲染进程只负责展示；网页版使用 Electron `<webview>`。

## 开发与运行

```bash
npm install
npm run dev          # Vite HMR + 主进程热重启
npm run build        # 构建 main / preload / renderer
npm start            # 构建后运行
npm run dist         # 打包免安装 Windows 应用（release/）
```

### 内置微软登录 Client ID（可选）

默认构建不内置 Client ID，需要在「设置 → 账号」中填写自己的 Azure 公共客户端 ID（或使用账号弹窗里的输入框）。如果希望像 PCL 一样开箱即用，可以在构建时注入：

```powershell
# PowerShell（Windows）
$env:TIDE_MS_CLIENT_ID='你的 Azure 应用（公共客户端）ID'
npm run dist
```

```bash
# bash
TIDE_MS_CLIENT_ID='你的 Azure 应用（公共客户端）ID' npm run dist
```

注入后，发行版会默认使用该 ID，账号页显示「已内置客户端 ID」，用户无需再注册 Azure 应用；仍可在设置里填写自己的 ID 覆盖。`npm run dev` 同样读取该环境变量。

打包结果：

- `release/Riptide-win32-x64/Riptide.exe`（免安装）
- `release/Riptide-0.4.3-win64.zip`（分发包）

> 构建时注入 Client ID 的环境变量仍沿用 `TIDE_MS_CLIENT_ID`，避免破坏已有脚本。

> 若环境中设置了 `ELECTRON_RUN_AS_NODE=1`（部分 IDE / Agent 会设置），Electron 会以 Node 模式运行并报 `setAppUserModelId` 错误，运行前请清除该变量。

数据目录：`%APPDATA%\Riptide`（配置、实例、日志、JRE、整合包缓存）。从旧版升级时，`%APPDATA%\TideLauncher` 会在首次启动时自动重命名迁移，存档、账号与配置不会丢。

## 目录结构

```
src/
  main/
    core/          net / versions / installer / loader / launcher / java / auth
                   mods / logs / instances
    features/      changelog / curseforge / modpack / ai / instancesExtra
    ipc.ts         全部 IPC 接口
  preload/         contextBridge
  renderer/        React 页面：主页 / 实例 / 实例详情 / 下载 / 资源 / 发现 / AI / 设置
  shared/          共享类型与 API 定义
```

## 说明与限制

- 微软登录支持两种方式：
  - **网页登录**：使用内置的公开社区客户端 ID，在启动器窗口内打开微软官方登录页，无需注册 Azure；它借用了公开应用身份，微软条款不保证允许，存在被限制的风险，请自行判断。
  - **设备代码**：填写自己的 Azure 公共客户端 ID，或用 `TIDE_MS_CLIENT_ID` 在构建时内置（开源仓库不内置任何第三方 ID）。
- CurseForge **整合包**暂未支持一键安装（仅支持 Modrinth `.mrpack`）；单个模组/资源包/光影可直接安装。
- 「发现」页的 Wiki、NameMC 等站点在系统浏览器中打开，需要网络。
- 本项目仅供学习与技术演示，使用前请确保拥有正版 Minecraft。

## 致谢

- [PCL2](https://github.com/Meloong-Git/PCL) · [Axolotl Launcher](https://github.com/Axolotl-Launcher/Axolotl)
- [BMCLAPI](https://bmclapi2.bangbang93.com/) · [MCIM](https://mod.mcimirror.top) · [Modrinth](https://modrinth.com) · [CurseForge](https://www.curseforge.com)
- [authlib-injector](https://github.com/yushijinhun/authlib-injector) · [Adoptium](https://adoptium.net) · [Chunkbase](https://www.chunkbase.com)
