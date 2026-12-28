import { ShieldCheckIcon } from '@phosphor-icons/react';
import { Helper } from '../components/Cats';
import { Risk } from '../components/UI';
import { levels } from '../shared/utils';

const policies = {
  safe: '仅指定目录内的 .tmp、.log、.cache、.dmp，修改时间有效且超过时间限制。快速扫描只默认勾选这些文件。',
  caution: '近期缓存、系统缓存、文档、照片、安装包、模型、无后缀或未知文件，必须由你明确确认。',
  keep: '系统关键文件、数据库、密钥、证书、重要配置、虚拟磁盘及部分游戏资源，禁止清理。包括 .ssh、.gnupg、用户注册表和部分浏览器登录数据。',
};
const scopes = [
  ['用户临时文件', '使用系统返回的用户临时目录，超过 24 小时才可能默认勾选。', '%TEMP%'],
  ['浏览器缓存', '只查指定缓存目录的直接子文件，超过 7 天才可能默认勾选。', 'Chrome、Edge、360 浏览器的默认用户缓存，以及 Windows INetCache。'],
  ['应用缓存', '微信、QQ 和钉钉的指定缓存、日志和临时目录。超过 7 天才可能默认勾选。', '仅限预设的 Cache、Code Cache、GPUCache、Logs、xlog 或 Temp 子目录，不扫描整个聊天文件夹。'],
  ['系统缓存', '全部至少需要确认，不会自动勾选。', 'Windows 临时文件、预读取、更新下载、日志、缩略图和错误报告。'],
  ['其他磁盘', '检查盘根目录的 Temp、Tmp、Cache、Logs 和已迁到该盘的用户缓存。仅有相同目录名不会自动判为安全。', '快速扫描只列出至少 1 KB 的文件，除浏览器缓存外最多向下 8 层。'],
  ['大文件分析', '默认查找所选盘中至少 50 MB 的文件，最多向下 7 层。可以打开深度扫描或选择文件夹。', '不会因为体积大就建议删除。虚拟机、游戏库、部分开发环境和项目目录下的大文件受保护。'],
  ['空间地图', '不限文件大小和目录层数。每个文件夹的大小包含它的子目录，另列本层文件。', '统计的是文件逻辑大小，受保护区域、链接和读取失败的位置会跳过。文件清单逐项保护或要求确认，不自动勾选。超过 5 万个文件时可进入子目录，或按每批 5 万个查看本层文件。'],
  ['地图 AI 清理建议', '先在本机按目录、类别和修改时间整理缓存、日志、临时文件、安装包及压缩包等。确认后只发送所选分组的摘要。', '整盘或超大范围优先复查最多 20 个位置，最多从 5 万个文件中选取 20 组。跳过保护项和已有有效 AI 谨慎或保留意见的文件。建议仅供核对，不会自动勾选或降低本地保护等级。'],
];
export default function ScanRules() {
  return <div className="stack">
    <div className="page-header row"><Helper job="rules" />
      <div><h1>扫描规则</h1><p>扫描时只读文件信息。AI 分析需要你单独确认。</p></div>
    </div>
    <section className="panel glass">
      <h2>如何决定哪些文件能清理？</h2>
      {(Object.keys(levels) as Safety[]).map(level => <div key={level} className="policy row"><Risk level={level} /><p>{policies[level]}</p></div>)}
    </section>
    <section className="panel glass rules">
      <h2>扫描范围与时间限制</h2>
      {scopes.map(([name, text, detail]) => <details key={name}><summary>{name}</summary><p>{text}</p><p>{detail}</p></details>)}
    </section>
    <section className="panel glass stack">
      <h2 className="row"><ShieldCheckIcon />你的文件怎么被保护？</h2>
      <p>扫描会跳过 Windows 核心目录、程序安装目录、回收站、恢复区域和链接。没有权限读取的目录也会跳过。</p>
      <p>两分钟内刷新同一范围时，优先重新读取有变化的目录。短期索引只保存在内存中。需要完整重扫时，请通过「扫描范围」重新开始。</p>
      <p>清理前重新核对路径、文件类型、大小、修改时间和风险。文件发生变化就停止处理该项。AI 不能降低本地保护等级。</p>
      <p>所有清理通过系统回收站执行。撤销只尝试还原本次会话最近一批，未确认还原的文件请在回收站检查。系统还原点不能替代个人文件备份。</p>
    </section>
  </div>;
}
