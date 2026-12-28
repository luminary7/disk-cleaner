const path = require('node:path').win32;
const scanner = require('./scanner');
const { evaluate } = require('./rule-engine');

const LIMIT = 20;
const cacheDir = /(?:^|\\)(?:cache(?:_data)?|code cache|gpucache|shadercache|inetcache|d3dscache|缓存)(?:\\|$)/i;
const tempDir = /(?:^|\\)(?:temp|tmp|logs?|crashdumps|临时文件|日志)(?:\\|$)/i;
const categories = new Map([
  ['.log', '日志'], ['.etl', '跟踪日志'], ['.tmp', '临时文件'], ['.temp', '临时文件'],
  ['.cache', '缓存文件'], ['.dmp', '崩溃转储'], ['.msi', '安装包'], ['.msix', '安装包'],
  ['.appx', '安装包'], ['.zip', '压缩包'], ['.7z', '压缩包'], ['.rar', '压缩包'],
]);

function classify(dir, name) {
  const ext = path.extname(name).toLowerCase();
  if (ext === '.exe' && /(?:^|[._ -])(?:setup|installer)(?:[._ -]|$)/i.test(name) && !/uninstall/i.test(name)) return '安装包';
  if (cacheDir.test(dir) && (/^f_[\da-f]+$|^data_\d+$/i.test(name) || ext === '.bin')) return '缓存数据';
  return categories.get(ext);
}

const byPriority = (a, b) => b.priority - a.priority || b.size - a.size;
const identity = (file, meta) => path.normalize(file).toLowerCase() + '\0' + meta.size + '\0' + meta.mtimeMs;

// 整盘和超大子树只选占用靠前的直属目录。沿广度遍历顺序标记归属，不展开无关路径。
async function shortlist(folders, index, folder, signal) {
  const selected = [];
  const branch = new Uint8Array(folders.length);
  for (let i = index; i < folders.length; ++i) {
    if ((i - index) % 8192 === 8191) await new Promise(resolve => setImmediate(resolve));
    if (signal?.aborted) break;
    const row = folders[i];
    const parent = i === index ? 1 : branch[row.parent];
    if (!parent) continue;
    const name = i === index ? folder : row.name;
    const priority = cacheDir.test(name) || tempDir.test(name) ? 2 : parent;
    branch[i] = priority;
    if (!row.ownSize || !row.ownCount) continue;
    const entry = { size: row.ownSize, count: row.ownCount, priority };
    if (selected.length === LIMIT && byPriority(entry, selected[LIMIT - 1]) >= 0) continue;
    const parts = [];
    for (let p = i; p !== index; p = folders[p].parent) parts.push(folders[p].name);
    entry.folder = path.join(folder, ...parts.reverse());
    if (evaluate(path.join(entry.folder, '\\'), 0, 'large-file') === 'keep') continue;
    selected.push(entry);
    selected.sort(byPriority);
    if (selected.length > LIMIT) selected.pop();
  }
  return selected;
}

async function collectCandidates({ folders, index, folder, ownOnly, cache = {} }, notify = () => {}, signal) {
  const start = performance.now();
  const current = folders[index];
  const broad = !ownOnly && (folder === path.parse(folder).root || current.count > scanner.INSPECT_LIMIT);
  const dirs = broad ? await shortlist(folders, index, folder, signal) : [{ folder }];
  const deep = !ownOnly && !broad;
  const expected = ownOnly ? current.ownCount : current.count;
  const cutoff = Date.now() - 7 * 86400000;
  // Windows 的同一路径可能来自不同大小写的入口，不能因此丢掉已有的谨慎或保留意见。
  const blocked = new Set();
  for (const [file, entry] of Object.entries(cache)) {
    if (entry && entry.result?.safety !== 'safe') blocked.add(identity(file, entry));
  }
  const groups = new Map();
  let visited = 0, skipped = 0, partial = false, totalSize = 0, directories = 0;
  for (const dir of dirs) {
    if (signal?.aborted || visited >= scanner.INSPECT_LIMIT) break;
    const remaining = scanner.INSPECT_LIMIT - visited;
    if (visited && dir.count > remaining) { partial = true; continue; }
    const options = { mode: 'inspect', folder: dir.folder, deep, ...(!deep && { offset: 0 }) };
    let result;
    try {
      result = await scanner.scan(options, data => notify({
        ...data, recent: [], elapsedMs: Math.round(performance.now() - start),
        visited: visited + Math.min(remaining, data.visited), matches: visited + Math.min(remaining, data.matches),
        totalSize: totalSize + data.totalSize, directories: directories + data.directories, skipped: skipped + data.skipped,
      }), signal);
    } catch (err) {
      // 地图生成后，有些临时目录可能已被所属应用移除。
      if (!broad || !err.message.startsWith('无法读取所选位置')) throw err;
      ++skipped;
      continue;
    }
    visited += Math.min(remaining, result.visited);
    skipped += result.skipped;
    if (signal?.aborted || result.cancelled) return { groups: [], visited, skipped, partial: true, cancelled: true };
    totalSize += result.totalSize;
    directories += result.directories;
    if (result.hasMore || result.visited > remaining) partial = true;
    for (const file of result.items.slice(0, remaining)) {
      if (!file.size || file.safety === 'keep') continue;
      const parent = path.dirname(file.path);
      const category = classify(parent, file.name);
      if (!category || (blocked.size && blocked.has(identity(file.path, file)))) continue;
      // 按时间拆开同类型文件，避免新旧混在一组。优先级只影响排序，不能修改清理评级。
      const old = file.mtimeMs > 0 && file.mtimeMs < cutoff;
      const kind = category + (old ? '（7 天未修改）' : '（近期或时间未知）');
      const key = parent + '\0' + kind;
      if (!groups.has(key)) {
        const priority = (old ? 3 : 0) + (category === '压缩包' ? 0 : category === '安装包' ? 1 : 2);
        groups.set(key, { path: parent, kind, items: [], priority, size: 0 });
      }
      const group = groups.get(key);
      group.items.push(file);
      group.size += file.size;
    }
  }
  const cancelled = !!signal?.aborted;
  const chosen = cancelled ? [] : [...groups.values()].sort(byPriority).slice(0, LIMIT);
  return {
    groups: chosen.map(({ path, kind, items }) => ({ path, kind, items })), visited, skipped, cancelled,
    partial: partial || cancelled || skipped > 0 || visited < expected || groups.size > LIMIT,
  };
}

module.exports = { collectCandidates };
