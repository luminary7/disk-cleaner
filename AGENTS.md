# AGENTS.md

本仓库是 Windows x64 桌面应用「我的磁盘怎么红红的，是要谈恋爱了吗」。2.1 用同一套界面承载快速扫描、逐项清理、大文件分析和 AI 辅助。详细说明见 [DEVELOPMENT.md](DEVELOPMENT.md)。

## 本地命令

```bash
npm ci
npm run build:native      # 在 Windows 上编译只读目录枚举模块
npm run electron:dev      # 完整应用
npm run dev               # 仅网页预览，没有磁盘权限
npm run typecheck
npm test                  # 规则、枚举、失效、取消、AI 与更新状态
npm run build             # 仅构建渲染进程
npm run verify:ui         # 构建后在隔离窗口验证模拟清理流程
npm run electron:build    # 构建 x64 安装包并校验，不发布
npm run verify:release    # 复核已有发布文件
```

## 模块边界

- Electron 和 React 19 通过 preload 白名单通信。保持 contextIsolation、sandbox 开启，渲染进程不使用 Node.js。IPC 通道名采用 `模块:动作`，桥接名使用 camelCase，类型同步到 `src/vite-env.d.ts`。
- `native/directory.cpp` 只枚举目录、大小、时间戳和驱动器信息。`electron/scanner.js` 决定范围与深度，提供 Node 兼容路径，`electron/scan-index.js` 管理短期索引。
- `electron/scan-targets.js` 是标准扫描目录的唯一清单，`electron/rule-engine.js` 负责本地分级和原因。同步检查 `src/pages/ScanRules.tsx`。
- `electron/operations.js` 保存扫描快照和任务状态，`electron/file-operator.js` 执行回收、还原与系统还原点操作。`electron/updater.js` 管理 GitHub 更新。
- `src/App.tsx` 协调导航、任务与两组结果。`Home.tsx` 负责首页和范围选择，`Results.tsx` 复用同一个虚拟列表，`SpaceOverview.tsx` 从已有结果计算统计。其余页面按需要加载。
- 样式使用 `src/index.css`、`src/workspace.css` 和 `src/themes.css`。原版默认主题、三套可选猫猫主题与分层猫咪见 `src/components/Cats.tsx`。保留跟随系统、减少动效、关闭音效与低透明度适配。代码注释使用中文。

## 清理与验证

- 扫描跳过受保护路径和链接。`safe` 可以默认勾选，`caution` 需确认，`keep` 禁止清理。AI 只能提高风险等级。
- 清理只接受主进程仍持有的扫描编号。操作前复核真实路径、文件类型、大小、修改时间和安全等级。用户文件只能通过 `shell.trashItem` 回收。
- 取消后只尝试还原本批成功项。不要凭文件名猜测，不覆盖原位置已有文件。回收字节数不等于已经释放的空间。
- 测试使用独立样本、模拟回收站及模拟 AI，不对用户文件执行真实清理。改扫描器时比较命中集合、分级和时间，完整重扫与增量刷新分别测量。
- 默认命令只生成本地构建。发布与上传需要用户明确授权。
