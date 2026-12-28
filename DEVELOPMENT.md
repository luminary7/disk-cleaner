# 磁盘红红 2.2.0 开发与发布

## 1. 启动与构建

Windows x64 上使用 Node.js 22、npm 和 Visual Studio 2022 的 C++ 桌面开发组件。编译原生模块还需要 Windows SDK 与 Python。先运行 `npm ci`，首次构建或修改 `native/` 后运行 `npm run build:native`。

| 命令 | 作用 |
| --- | --- |
| `npm run dev` | 启动 Vite 预览，默认端口 5173 |
| `npm run electron:dev` | Vite 和 Electron 联调 |
| `npm run typecheck` | 执行严格 TypeScript 检查 |
| `npm run verify:rules` | 验证本地分级与模拟回收站 |
| `npm test` | 运行规则测试及 Node 内置测试 |
| `npm run build` | 仅生成 `dist/` |
| `npm run verify:ui` | 构建后在隐藏的 Electron 窗口检查真实桥接和模拟文件清理，使用独立设置目录 |
| `npm run preview` | 预览渲染进程构建 |
| `npm run electron:build` | 编译 Windows 原生模块、类型检查、构建页面、检查界面、生成 NSIS 安装包并校验，不上传 |
| `npm run verify:release` | 复核已有安装包与更新清单 |
| `npm run publish:github:dry` | 本地打包校验，不连接发布接口 |

应用 ID 保持 `com.cdrive.cleaner`，沿用原产品名称，支持从旧版沿用本地预设。桌面安装包和免安装调试目录都位于 `release/v2.2.0/`。

## 2. 扫描链路

1. `src/pages/Home.tsx` 提供磁盘、目录和大小范围选择。`src/App.tsx` 保留快速扫描、大文件分析、空间地图及当前文件夹清单，页面切换不必重新扫描。
2. `electron/preload.js` 暴露限定接口。`electron/main.js` 校验主窗口、可用盘符、文件夹选择记录及扫描参数。进度通过 `scan:progress` 发送小范围预览，最终结果经 `scan:start` 一次返回 JSON 字符串。
3. `electron/scanner.js` 按批次遍历。`native/directory.cpp` 在后台使用 Windows 目录枚举读取大小和修改时间，过滤重解析点及低于阈值的文件。没有原生模块时使用有并发上限的 Node 路径。无需申请管理员权限或直接读取磁盘扇区。
4. `electron/scan-targets.js` 为快速扫描和清理复核提供相同的目录。用户临时目录及应用目录按实际所在盘符筛选，避免选 C 盘却检查迁移到其他盘的目录。`electron/rule-engine.js` 同时提供安全等级和详情说明。
5. `electron/scan-index.js` 维护两分钟内存索引。按一级目录区分整盘变动，目录更名时丢弃旧子树。扫描入口再按卷、目录编号和创建时间核对，防止同一路径换成另一目录后沿用旧记录。刷新时重新计算分级，未监听的分区重新读取。范围、深度、阈值变化或主动完整重扫会重建索引。取消、回收和还原后清理相关索引。目录通知可能受系统限制，完整扫描入口始终可用。

原生模块通过 Node-API 编译。开发期从 `native/build/Release/directory.node` 加载，打包后从 `resources/directory.node` 加载。安装包中不包含构建工具。可在文件列表点扫描统计后的信息按钮确认使用的引擎。

### 空间地图

- 从首页「扫描文件夹占用」或侧栏「空间地图」启动。大文件结果页也可按相同范围重新统计。模式 `space` 不限深度和文件大小，沿用受保护路径、盘根系统文件和链接排除规则。原生模块在各目录内累计直属文件数、逻辑大小和至少 50 MiB 的大小。盘根额外交给 JS 过滤，扫描器每读完一个目录就把直属统计累加到祖先。刷新缓存只保存直属统计。
- `electron/operations.js` 保留当前目录树。扫描中通过 `scan:progress` 的 `levelJSON` 更新正在浏览的层级，点击目录后 `space:level` 立即切换视图。扫描过程中可以浏览和搜索，完成或停止后才能打开文件清单。中途停止只保留已读部分。
- `src/pages/SpaceMap.tsx` 按当前已统计的文件夹大小分配色块面积。「本层文件」单独计入，右侧小文件量只包含小于 50 MiB 的文件。整盘时另列系统已用与文件总大小的差额。扫描中差额包含尚未读取的目录。跳过的区域、硬链接、压缩及稀疏文件等也会影响差额，不能据此推断可回收量。
- `space:inspect` 只接受当前目录编号，在主进程重建并复核路径。复查本层或子树时使用 `large-file` 分级，不自动勾选。盘根仅查看本层。子树超过 5 万个文件时继续进入子目录，单层超过 5 万项时按目录枚举顺序分批读取，每次切换会清空勾选。外部增删可能改变顺序，请刷新地图。回收、回滚或还原后旧树失效。
- 右键色块、目录排行或路径栏可在文件资源管理器中打开对应目录。`space:open` 用当前目录编号还原路径并检查类型、真实路径及保护规则。扫描中也能打开。「本层文件」对应当前目录，合并色块只能打开父目录或显示具体列表。
- 「AI 清理建议」分析当前真实目录，右键可指定子目录或只看本层。`space:prepare-ai` 调用 `electron/space-candidates.js` 在本地重新读取，按目录、类型和最近 7 天是否修改分组。排除保护项和仍有效的 AI 谨慎、保留意见。整盘或超大范围优先复查缓存、临时文件、日志及直属文件占用较大的最多 20 个位置，最多选取 5 万个文件、20 组摘要。部分地图、未读完或超量时注明部分范围。
- `src/pages/SpaceAdvice.tsx` 先展示本地预览，允许排除分组。确认后 `space:analyze` 只发送所选目录路径（遮盖标准用户目录名）、类别、数量、大小和最近修改时间。服务只能按批内编号给出是否建议核对及原因。建议保留的组不可选，建议核对的组可展开逐个选择或整组勾选。沿用现有文件级复核、确认、回收与撤销流程，成功项从清单移除。

## 3. 界面和交互

- React 19、TypeScript、Phosphor 图标和 CSS。Windows 标题栏保留最小化、最大化和关闭控件。玻璃效果由背景模糊、半透明填充和高光模拟，尊重系统减少动效和减少透明度偏好。
- `src/pages/Results.tsx` 共用搜索、分类、风险筛选、连续勾选和虚拟滚动。每次只渲染可见行及上下缓冲。切换筛选后清空勾选，避免在视野外操作文件。
- `src/pages/SpaceOverview.tsx` 从当前会话聚合类型、直接所在目录及最大的十个文件。统计只覆盖找到的条目，不代表整块磁盘的完整构成。
- `src/components/Tasks.tsx` 处理任务进度、详情、预览、确认与结果。`src/components/UI.tsx` 提供共享对话框、文件图标和等级标记。
- `src/pages/AIAssistant.tsx` 提供配置和对话。只用 `react-markdown` 和 `remark-gfm` 渲染助手回复，用户输入和对话上下文保留原文。禁用原始 HTML 和外部图片，HTTPS 链接点击后经主进程打开。`SettingsPage.tsx` 提供外观、恢复设置及操作记录。`About.tsx` 和 `Changelog.tsx` 提供更新、版本记录、作者链接和彩蛋。

### 猫猫主题和互动

- `src/components/Cats.tsx` 管理原版默认主题和三种可选猫猫主题的标识、旧版偏好映射、分层猫咪及子页面助手。素材位于 `src/assets/themes/`。硬盘、猫身、爱心和主题装饰分别绘制，首页按钮只触发猫身与爱心动画。左上角图标在原生拖动区域之外，由 `App.tsx` 打开彩蛋。
- `src/themes.css` 为四个主题定义颜色、背景和装饰位。设置中的四张预览始终使用自己的主题。状态文字、谨慎项确认和已保护项限制不随外观改变。
- `localStorage.themeChoice` 记录 `classic`（默认）、`strawberry`、`mint` 或 `moon`。默认主题的明暗用 `localStorage.classicMode` 记录，初始为 `system`，也可以选择 `light` 或 `dark`。迁移旧版 `localStorage.theme` 时保留手选的薄荷、月球和明暗偏好。2.1.0 自动写入的草莓与手选草莓无法区分，统一回到默认主题。捏猫开关记录在 `localStorage.catSound`，默认开启。玩具鸭音效是本地合成的短 WAV，连点时复用同一播放器。
- `npm run verify:ui` 在隔离的静音窗口检查主题、声音播放进度、侧栏彩蛋，以及模拟 AI 回复的 Markdown 排版与链接过滤。修改互动时还需覆盖连点、长按、静音、键盘、缩小窗口和系统减少动效。

## 4. 清理和恢复

`electron/operations.js` 保管主进程的文件扫描记录。`clean:execute` 只接收文件编号和确认标记，目录编号和已过期的编号无法执行。单文件与批量共用同一路径。清理完成后从各份记录同步移除成功项，失败项保留。

`electron/file-operator.js` 在操作前再次检查路径、普通文件类型、大小、修改时间和风险。禁止清理磁盘根目录、受保护区域、重定向路径或 `keep` 项。用户确认的 `caution` 项可按偏好先尝试创建还原点，创建失败会在结果提示。最多 12 个并行回收任务。`clean:cancel` 停止分派，等待在途项并尝试还原。日志位于 `userData/logs/`。

`clean:restore` 只尝试撤销本次会话最后一个成功批次。回收站通过 Windows Shell 查询，路径、文件大小和回收时间需同时匹配，不覆盖已存在文件。若未确认还原，用户仍可在系统回收站核对。还原点与回收站均不能替代独立备份。

## 5. AI 和隐私

`electron/providers.json` 是内置预设的唯一来源。自定义端点支持 HTTPS 和本机 HTTP。`electron/ai-provider.js` 提交文件元信息并按批内编号核对返回结果。文件名和路径只作为数据。重复分析命中需要相同路径、大小及修改时间。前端和主进程分别取较严格的建议，AI 不能解锁保护项。

`electron/store.js` 使用 `userData/config.json`。配置文件包含 API Key 和分析缓存，不能作为调试材料、附件或仓库文件公开。不要用真实用户密钥做自动化测试。

## 6. 基准测试与回归

`node scripts/benchmark.js` 只读测量项目依赖目录、当前系统盘的快速扫描和大文件扫描。每个场景运行三轮，区分完整枚举与短期刷新。结果只输出汇总计数，不输出文件名。可传旧版的 `electron` 目录做交替比较。以下示例使用此次升级前在本机保留的快照。

```powershell
node scripts/benchmark.js .cache/v1-20261214/electron
node scripts/benchmark.js .cache/v1-20261214/electron quick
node scripts/benchmark.js .cache/v1-20261214/electron large
```

在另一台机器上使用自行保存的旧版源码目录替换该路径。完整枚举不复用应用的目录索引，操作系统仍可能缓存文件属性。先核对命中、字节数、默认可选数和同路径条目，再计算各轮耗时的中位数。动态目录可能在运行期间发生变化。

`npm test` 不执行真实磁盘清理或对外 AI 请求。文件变化测试只操作独立临时目录中的自建样本。要强制检查原生模块，先运行 `npm run build:native`，再在 PowerShell 当前会话中设置 `$env:REQUIRE_NATIVE='1'` 后运行 `npm test`。

## 7. GitHub 更新与发布

`electron/updater.js` 使用 `electron-updater`，目标仓库为 [luminary7/disk-cleaner](https://github.com/luminary7/disk-cleaner/releases)。应用只在安装版或打包版启用更新检测，下载及重启安装必须由用户触发。开发模式、离线、更新清单缺失和下载失败有相应状态。更新就绪时，进行中的文件操作会阻止重启。

1. 确认版本号与 `src/shared/releases.ts` 一致，执行 `npm test` 和 `npm run electron:build`。
2. 核对 `release/v2.2.0/` 中同次生成的 `NoRedDisk-Setup-2.2.0.exe`、`.exe.blockmap` 和 `latest.yml`。`verify:release` 校验 SHA-512、包大小、版本、GitHub 更新源和原生模块。
3. 获得明确发布授权后，使用 `v2.2.0` 标签创建 GitHub Release 草稿。将上述三个文件和它们的 SHA-256 校验清单 `SHA256SUMS.txt` 一起上传。也可使用 `npm run publish:github` 在已配置发布凭据的环境重新构建并上传草稿，再补充该次构建的校验清单。不要把两次构建的安装包和清单混用。
4. 确认代码签名策略与安装包后再公开草稿。只有正式发布并附带匹配的更新清单后，才能验证真实 GitHub 升级。参考 [electron-builder 更新文档](https://www.electron.build/docs/features/auto-update/)。

历史 OSS 上传脚本 `scripts/publish-oss.mjs` 仍保留，不参与默认构建或 GitHub 更新。它需要额外的上传依赖与授权。

## 历史说明

`task_plan.md`、`findings.md` 和 `progress.md` 记录早期 AI 裁定的实验。[早期 OpenSpec 提案](openspec/changes/harden-cleanup-safety-rules/specs/cleanup-safety-policy/spec.md) 中的强制删除开关、单独的 `clean:single` 接口以及未知类型一律锁定的设想没有沿用。2.0 对普通未知类型要求人工确认，命中保护条件时禁止回收。现行规则以 [本地判定](electron/rule-engine.js)、[规则样例](scripts/verify-rules.js) 和 [回归测试](scripts/verify-v2.js) 为准。
