const path = require('node:path');
const os = require('node:os');

const local = process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local');
const roaming = process.env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming');
const windows = process.env.windir || 'C:\\Windows';

function group(category, name, base, ...folders) {
  return folders.map(folder => ({ category, name, dir: path.join(base, folder) }));
}

const webCaches = ['Cache', 'Code Cache', 'GPUCache'];
// 目录只定义一次，供扫描器与删除前复核共用。
module.exports = [
  { category: 'temp', name: '用户临时文件', dir: os.tmpdir() },
  ...group('browser', 'Chrome 缓存', local, 'Google/Chrome/User Data/Default/Cache/Cache_Data', 'Google/Chrome/User Data/Default/Code Cache/js'),
  ...group('browser', 'Edge 缓存', local, 'Microsoft/Edge/User Data/Default/Cache/Cache_Data'),
  ...group('browser', '360 浏览器缓存', local, '360Chrome/Chrome/User Data/Default/Cache'),
  ...group('browser', 'Windows Internet 缓存', local, 'Microsoft/Windows/INetCache'),
  ...group('app', '微信缓存', path.join(roaming, 'Tencent/WeChat'), ...webCaches, 'logs', 'xlog'),
  ...group('app', 'QQ 缓存', path.join(roaming, 'Tencent/QQ'), ...webCaches, 'Logs', 'Temp'),
  ...group('app', '钉钉缓存', path.join(roaming, 'DingTalk'), ...webCaches, 'logs', 'Temp'),
  ...group('system', 'Windows 临时文件', windows, 'Temp'),
  ...group('system', 'Windows 预读取缓存', windows, 'Prefetch'),
  ...group('system', 'Windows 更新缓存', windows, 'SoftwareDistribution/Download'),
  ...group('system', 'Windows 日志文件', windows, 'Logs'),
  ...group('system', '缩略图缓存', local, 'Microsoft/Windows/Explorer'),
  ...group('system', 'Windows 错误报告', process.env.ALLUSERSPROFILE || 'C:\\ProgramData', 'Microsoft/Windows/WER'),
].filter(({ dir }) => path.isAbsolute(dir) && path.parse(dir).root !== dir);
