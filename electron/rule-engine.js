/**
 * 内置规则引擎
 * 离线判断每条扫描项的安全等级
 *
 * 分级参考：
 *   keep    — 禁止清理（系统文件、密钥、数据库和受保护资源）
 *   caution — 谨慎删除（普通用户文档、模型、可执行模块，需人工确认）
 *   safe    — 默认清理（指定目录内满足类型和时间条件的文件）
 */

// 系统目录黑名单 — keep，永远不扫不删
// 注意：不屏蔽整个 Windows，只屏蔽核心子目录，允许扫描 Temp/Prefetch 等可清理目录
const SYSTEM_EXCLUSIONS = [
  /^[A-Z]:\\Windows\\(?:System32|SysWOW64|WinSxS|assembly|Microsoft\.NET|Installer|servicing|Globalization|AppReadiness)(?:\\|$)/i,
  /^[A-Z]:\\(?:Program Files(?: \(x86\))?|ProgramData\\WindowsApps)(?:\\|$)/i,
  /^[A-Z]:\\(?:Boot|System Volume Information|\$Recycle\.Bin|Recovery)/i,
];

// 与扫描器共用完整目录，避免仅凭文件夹名将用户数据当作缓存。
const path = require('path').win32;
const targets = require('./scan-targets');
const cleanupRoots = targets
  .filter(({ category, dir }) => category !== 'system' && path.dirname(dir) !== path.parse(dir).root)
  .map(({ category, dir }) => ({ category, prefix: path.join(dir, '\\').toLowerCase() }));

// 大文件高风险目录 — keep
const HIGH_RISK_DIR_MARKS = [
  '\\.git\\',
  '\\game\\',
  '\\games\\',
  '\\steam\\',
  '\\steamapps\\',
  '\\epic\\',
  '\\common\\',
  '_data\\',
  '\\minecraft\\',
  '\\projects\\',
  '\\node_modules\\',
  '\\vendor\\',
  '\\python\\',
  '\\anaconda\\',
  '\\miniconda\\',
  '\\envs\\',
  '\\wsl\\',
  '\\virtual machines\\',
  '\\vms\\',
];

// 系统关键文件类型 — keep
const SYSTEM_FILE_EXTS = [
  '.sys', '.ocx', '.drv', '.cpl',
];

// 虚拟磁盘/镜像与常见游戏资源 — keep
const HIGH_RISK_FILE_EXTS = [
  '.vhd', '.vhdx', '.vmdk', '.qcow2', '.pak', '.obb',
];

// 数据库、密钥、证书、配置等结构性高价值文件 — 始终 keep
const STRUCTURAL_FILE_EXTS = [
  '.db', '.sqlite', '.sqlite3',
  '.env', '.key', '.pem', '.pfx', '.p12', '.crt', '.cer',
  '.kdbx', '.wallet',
  '.conf', '.config', '.toml', '.yaml', '.yml', '.ini', '.cfg',
];

// 其余类型（包括文档、模型、压缩包和备份）至少需要确认。
const CACHE_SAFE_EXTS = ['.tmp', '.log', '.cache', '.dmp'];

function isExcludedPath(filePath) {
  return SYSTEM_EXCLUSIONS.some(pattern => pattern.test(filePath));
}

function isCleanupPath(filePath, category) {
  const lower = path.normalize(filePath).toLowerCase();
  return cleanupRoots.some(root => (!category || root.category === category) && lower.startsWith(root.prefix));
}

function isHighRiskPath(filePath) {
  // Cache_Data 是浏览器常见缓存目录，不是游戏的 *_Data 资源目录。
  const lower = filePath.toLowerCase().replaceAll('\\cache_data\\', '\\cache\\');
  return HIGH_RISK_DIR_MARKS.some(mark => lower.includes(mark));
}

const KEEP_EXTS = new Set([...SYSTEM_FILE_EXTS, ...HIGH_RISK_FILE_EXTS, ...STRUCTURAL_FILE_EXTS]);
// 全尺寸清单会列出没有常规扩展名的密钥、用户注册表和浏览器登录数据。
const PRIVATE_DATA = /\\(?:\.ssh|\.gnupg)\\|\\(?:ntuser|usrclass)\.dat(?:\.|$)|\\User Data\\.*\\(?:Login Data(?: For Account)?|Web Data|Cookies)(?:-.*)?$/i;
const systemCaches = targets.filter(t => t.category === 'system').map(t => path.join(t.dir, '\\').toLowerCase());

// 评级和详情页说明共用决策分支，批量扫描不重复构造说明文字。
const policies = {
  system: ['keep', '属于系统核心路径或受保护的文件类型。'],
  project: ['keep', '这个文件位于游戏、项目依赖或虚拟机等高风险位置。'],
  large: ['caution', '体积只能说明占用空间。请先核对文件用途和备份。'],
  review: ['caution', '该类型或位置不在默认清理范围内。'],
  recent: ['caution', '修改时间未知、文件较新或仍可能被使用。'],
  temp: ['safe', '位于用户临时目录，属于指定缓存类型，最后修改已超过 24 小时。'],
  cache: ['safe', '位于已知应用或浏览器缓存目录，属于指定缓存类型，最后修改已超过 7 天。'],
};

function policy(filePath, size, category, extra = {}) {
  const dot = filePath.lastIndexOf('.');
  const dotExt = dot < 0 ? '' : filePath.slice(dot).toLowerCase();
  if (KEEP_EXTS.has(dotExt) || isExcludedPath(filePath) || PRIVATE_DATA.test(filePath)) return policies.system;
  if (category === 'large-file' && /^[A-Z]:\\Windows\\/i.test(filePath) &&
      !systemCaches.some(prefix => filePath.toLowerCase().startsWith(prefix))) return policies.system;
  if ((category === 'large-file' || size >= 50 * 1048576) && isHighRiskPath(filePath)) return policies.project;
  if (category === 'large-file') return policies.large;
  if (!CACHE_SAFE_EXTS.includes(dotExt) || !isCleanupPath(filePath, category)) return policies.review;
  if (!Number.isFinite(extra.mtimeMs) || extra.mtimeMs <= 0) return policies.recent;
  const ageHours = (Date.now() - extra.mtimeMs) / 3600000;
  if (category === 'temp' && ageHours > 24) return policies.temp;
  if ((category === 'browser' || category === 'app') && ageHours > 168) return policies.cache;
  return policies.recent;
}

function evaluate(filePath, size, category, extra) {
  return policy(filePath, size, category, extra)[0];
}

module.exports = {
  evaluate,
  policy,
  isExcludedPath: isExcludedPath,
  isCleanupPath: isCleanupPath,
  SYSTEM_EXCLUSIONS: SYSTEM_EXCLUSIONS,
};
