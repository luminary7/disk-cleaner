<h1 align="center">我的磁盘怎么红红的，是要谈恋爱了吗？</h1>

<p align="center"><strong>找出悄悄占空间的文件，清不清，你说了算。</strong></p>

<p align="center">
  <a href="https://github.com/luminary7/disk-cleaner/releases/download/v2.2.0/NoRedDisk-Setup-2.2.0.exe"><strong>下载 Windows x64 安装包 · v2.2.0</strong></a>
  · <a href="https://github.com/luminary7/disk-cleaner/releases/latest">更新说明</a>
  · <a href="https://github.com/luminary7/disk-cleaner/issues">反馈问题</a>
  · <a href="DEVELOPMENT.md">开发文档</a>
</p>

**磁盘红红** 是一款 Windows 多盘清理工具。大文件加起来只有几百 GB，剩下的空间去了哪里？打开「空间地图」，就能看到每个文件夹连同子目录占了多少空间。扫描在本机完成，**无需配置 AI**。你确认后，选中的文件才会移至 Windows 回收站。

![空间地图按目录显示占用，右键可打开文件资源管理器或分析清理候选](docs/v2.2/space-map.png)

> 本页截图使用演示数据。v2.2.0 安装包未做代码签名。可在 [发布页](https://github.com/luminary7/disk-cleaner/releases/tag/v2.2.0) 核对 SHA-256。

## v2.2 新增空间地图

1. 在首页选中磁盘，点 **「扫描文件夹占用」**。也可以从侧栏「空间地图」指定一个文件夹。扫描时可以点击色块进入子目录，右键打开文件资源管理器。
2. 右侧按占用大小排列，每个文件夹还会列出其中小于 50 MB 的文件总量。「本层文件」只包含直接存放在当前目录里的文件。
3. 完成或停止扫描后，点「查看文件清单」或「查看本层文件」，手动勾选需要回收的文件。文件特别多时，可继续进入子目录，或分批查看本层文件。

**统计差额不代表可清理量。** 地图按文件逻辑大小汇总，扫描时还有目录等待读取。受保护路径、链接、访问权限、系统保留空间、硬链接和压缩文件等也会影响统计结果。

## 想先清缓存，从 C 盘开始

1. **查缓存。** 在首页勾选系统盘，点「快速扫描」。展开「类型与来源」，看看浏览器、微信、QQ 等各占了多少空间。只有符合规则的「可清理」项会默认勾选。
2. **看明细。** 点文件名查看完整路径、修改时间和判断理由。拿不准就点文件夹图标，在资源管理器里看一眼。按 `Ctrl + F` 可以搜应用、文件名或路径。
3. **核对再回收。** 点「移至回收站」，在确认窗口逐项「跳过」，也可以点「只留可清理项」。这一步仍可取消。
4. **想撤销时先别清空回收站。** 在完成窗口点「撤销本次清理」，或从「清理记录」尝试还原本次会话的最近一批。重启后请到 Windows 回收站查看。

| 按来源看缓存 | 按类型看空间占用 |
| :---: | :---: |
| [![垃圾清理列表，按应用和清理建议筛选](docs/v2.1/quick.webp)](docs/v2.1/quick.webp) | [![空间概览，选择文件类型或占用较大的目录](docs/v2.1/overview.webp)](docs/v2.1/overview.webp) |

**清完缓存还是满？** 回首页点「找大文件」。默认查找至少 50 MB 的文件，按大小排列，初始不勾选任何文件。也可以在「大文件分析」里指定文件夹，筛出半年或一年没动过的文件。打开「空间概览」，点图表或文件夹就能回到对应列表。图表只统计本次扫描找到的文件。

[查看大文件列表](docs/v2.1/large.webp) · [查看扫描范围](electron/scan-targets.js)

## 哪些文件会被选中？

| 清理建议 | 常见例子 | 处理方式 |
| --- | --- | --- |
| **可清理** | 指定用户临时目录中超过 24 小时的旧日志，或已知应用缓存目录中超过 7 天的缓存 | 快速扫描可预选，回收前仍需确认 |
| **需确认** | 个人视频、文档、安装包、模型、系统缓存和用途不明的文件 | 手动勾选后，还要确认已核对文件 |
| **已保护** | 数据库、密钥、证书、虚拟磁盘及部分游戏和项目资源 | 无法勾选，AI 也不能解除保护 |

只有指定位置中符合时间条件的 `.tmp`、`.log`、`.cache`、`.dmp` 文件才可能被预选。扫描会跳过受保护目录和链接。回收前，程序再次核对真实路径、文件类型、大小、修改时间和风险等级，发现变化就跳过该项。[查看本地规则](electron/rule-engine.js) · [查看回收前复核](electron/file-operator.js)

> **移入回收站后，文件仍会占用空间。** 确认不再需要后，再自行清空回收站。还原受回收站状态和同名文件影响，无法保证成功。系统还原点也不能替代个人文件备份。

## 可选的 AI 助手

在空间地图中右键文件夹，选择「AI 分析可清理项」，或点页头「AI 清理建议」分析当前目录。程序在本机按目录、类型和修改时间整理缓存、临时文件、日志、安装包等。整盘或超大范围优先复查最多 20 个位置，从最多 5 万个文件中选取最多 20 组。分析范围有限时，页面会标明「部分范围」。

| 发送前核对分组 | 按建议选择文件 |
| :---: | :---: |
| [![预览并排除不发送的分组](docs/v2.2/ai-preview.png)](docs/v2.2/ai-preview.png) | [![查看 AI 给出的理由，展开后单独勾选文件](docs/v2.2/ai-review.png)](docs/v2.2/ai-review.png) |

**地图分析只发送确认过的分组摘要。** 摘要包含目录路径、类别、数量、大小和最近修改时间，不含文件名或文件内容。标准用户目录名会隐藏，其他路径仍可能含隐私信息。可以点「本次不发」排除分组。AI 建议核对的项目默认不勾选，建议保留的组不能在此清单中勾选。

看不懂文件名时，可以先看本地判断，再选择是否请 AI 解释。支持 DeepSeek、MiniMax、硅基流动、Agnes AI 和自定义 OpenAI 兼容服务。[查看配置界面](docs/v2.1/assistant.webp) · [查看回复示例](docs/v2.1/markdown.webp)

- **单独分析文件时会发送什么？** 确认文件分析后，应用会向你配置的服务发送含文件名的路径、大小、修改时间和本地评级，不上传文件内容。标准用户目录名会被遮盖，其他路径仍可能包含个人信息。聊天会发送对话内容，服务商可能收费。
- **AI 能做什么？** 解释文件用途、提示风险。AI 只能提高本地风险等级，不能执行清理。大文件列表每次可分析最多 20 个已选且未分析的文件，未勾选时取当前排序中前 10 个未分析项。
- **哪些信息要保密？** API 密钥和分析记录保存在本机的 `config.json` 中。请勿把这个文件、完整路径或未打码的密钥贴到公开 Issue。

## 给红红换个背景

默认的冰蓝玻璃主题可跟随系统切换明暗。打开「偏好设置 → 外观主题」还能选下面三套。换肤会保留扫描结果、搜索和勾选。按住首页的小猫再松手，听听它会发出什么声音。

| 草莓牛奶 | 薄荷水族馆 | 晚安月球 |
| :---: | :---: | :---: |
| [![草莓牛奶主题](docs/v2.1/strawberry.webp)](docs/v2.1/strawberry.webp) | [![薄荷水族馆主题](docs/v2.1/mint.webp)](docs/v2.1/mint.webp) | [![晚安月球主题](docs/v2.1/moon.webp)](docs/v2.1/moon.webp) |

<details>
<summary><strong>安装、校验和更新</strong></summary>

在 [GitHub Releases](https://github.com/luminary7/disk-cleaner/releases) 下载 `NoRedDisk-Setup-2.2.0.exe` 即可。其余的 `.blockmap` 和 `latest.yml` 供应用更新使用，手动安装无需下载。

在安装包所在目录打开 PowerShell，运行以下命令，将结果与 [SHA256SUMS.txt](https://github.com/luminary7/disk-cleaner/releases/download/v2.2.0/SHA256SUMS.txt) 中同名文件的校验值比较。

```powershell
Get-FileHash -Algorithm SHA256 .\NoRedDisk-Setup-2.2.0.exe
```

安装后可在「关于与更新」检查新版，下载和重启安装都由你确认。「偏好设置」可关闭启动检查。从 2.1.0 升级后，若想继续使用草莓牛奶，请在[主题选择器](docs/v2.1/themes.webp)重新选择一次。

</details>

<details>
<summary><strong>扫描范围、刷新和快捷键</strong></summary>

- 快速扫描只检查指定目录，最多向下 8 层。浏览器缓存只看指定目录的直接子文件。按磁盘找大文件时默认最多向下 7 层，可开启深度扫描或将门槛改为 100 MB、500 MB 或 1 GB。
- 两分钟内点「刷新结果」可以复用未变化的目录信息。若刚移动过大量文件，可从「扫描范围」重新开始完整扫描。
- `Ctrl + 1` 至 `Ctrl + 5` 切换主要页面，`Ctrl + 6` 打开空间地图，`Ctrl + F` 搜索结果，按住 `Shift` 点击复选框连续选择，`Esc` 关闭对话框。切换筛选条件时会清空勾选。

</details>

## 从源码运行

Windows x64 环境，建议使用 Node.js 22.22 或同系列较新版本。编译原生目录枚举模块需要 Python、Visual Studio 2022 的 C++ 桌面开发工具和 Windows SDK。直接安装发行版无需这些工具。

```powershell
git clone https://github.com/luminary7/disk-cleaner.git
cd disk-cleaner
npm ci
npm run build:native
npm run electron:dev
```

`npm run dev` 可以单独预览界面。真实磁盘操作需要 Electron。开发时若未编译原生模块，应用可回退到 Node.js 扫描器。

```powershell
npm test
npm run electron:build
```

打包命令会编译原生模块，执行类型检查、前端构建和隔离界面验证，最后生成并校验 `release/v2.2.0/` 下的 Windows x64 安装包。此命令只在本地构建。

[开发与发布说明](DEVELOPMENT.md) · [回归测试](scripts/verify-v2.js) · [2.0 扫描实测与限制](docs/v2/review.md)

作者 [7号只会咕咕咕](https://github.com/luminary7) · [MIT](package.json)
