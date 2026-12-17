const fs = require('node:fs/promises');
const path = require('node:path');
const { promisify } = require('node:util');
const targets = require('./scan-targets');
const index = require('./scan-index');
const { isExcludedPath, evaluate } = require('./rule-engine');

const systemRoot = (process.env.SystemDrive || 'C:') + '\\';
let native;
if (process.platform === 'win32') {
  try {
    const binding = require(process.resourcesPath && !process.defaultApp
      ? path.join(process.resourcesPath, 'directory.node')
      : '../native/build/Release/directory.node');
    native = { read: promisify(binding.read), drives: promisify(binding.drives) };
  } catch (err) {
    console.warn('原生扫描器不可用，使用 Node 兼容模式', err.code);
  }
}

async function detectDrives() {
  const drives = native ? await native.drives() : (await Promise.all(
    Array.from('ABCDEFGHIJKLMNOPQRSTUVWXYZ', async letter => {
      const root = letter + ':\\';
      try {
        const { blocks, bsize, bavail } = await fs.statfs(root);
        if (blocks) return { path: root, label: '', total: blocks * bsize, free: bavail * bsize };
      } catch { /* 盘符不存在或不可用 */ }
    })
  )).filter(Boolean);
  return drives.map(drive => ({ ...drive, letter: drive.path[0], system: drive.path === systemRoot }));
}

// 兼容未编译原生模块的开发环境，限制同时发出的文件查询数。
async function readFolder(dir, minSize, signal) {
  const row = { dirs: [], files: [], count: 0, error: 0 };
  try {
    const entries = await fs.readdir(dir, { withFileTypes: true });
    for (let i = 0; i < entries.length && !signal?.aborted; i += 12) {
      await Promise.all(entries.slice(i, i + 12).map(async entry => {
        if (entry.isDirectory()) return row.dirs.push(entry.name);
        if (!entry.isFile()) return;
        ++row.count;
        try {
          const stat = await fs.lstat(dir + entry.name);
          if (stat.isFile() && stat.size >= minSize) row.files.push(entry.name, stat.size, stat.mtimeMs);
        } catch { row.error = 5; }
      }));
    }
  } catch (err) { row.error = err.code === 'ENOENT' ? 3 : 5; }
  return row;
}

function getRoots({ mode, drives, folder, deep }) {
  const roots = new Map();
  function add(dir, category, description, depth) {
    const prefix = path.join(dir, path.sep);
    if (!isExcludedPath(prefix)) roots.set(prefix.toLowerCase(), { prefix, category, description, depth });
  }
  if (folder) add(folder, 'large-file', '指定文件夹', Infinity);
  else for (const drive of drives) {
    if (mode === 'large') add(drive, 'large-file', '大文件', deep ? Infinity : 7);
    else {
      if (drive.toUpperCase() !== systemRoot.toUpperCase()) {
        for (const name of ['Temp', 'Tmp', 'Cache', 'Logs']) {
          add(path.join(drive, name), name.startsWith('T') ? 'temp' : 'app', name, 8);
        }
      }
      // 系统临时目录和用户资料可能已迁移到另一盘，只扫描本次选中的位置。
      for (const { dir, category, name } of targets) {
        if (path.parse(dir).root.toUpperCase() === drive.toUpperCase()) {
          add(dir, category, name, category === 'browser' ? 0 : 8);
        }
      }
    }
  }
  return [...roots.values()];
}

let sequence = 0;
async function scan(options, notify = () => {}, signal) {
  const start = performance.now();
  const mode = options.mode;
  const minSize = mode === 'large' ? (options.minMB ?? 50) * 1048576 : 1024;
  const engine = native && !options.compatible ? native : null;
  const roots = getRoots(options);
  const entryPoints = mode === 'quick' ? new Set(roots.map(root => root.prefix.toLowerCase())) : null;
  const id = ++sequence;
  const items = [];
  let reused = 0, visited = 0, skipped = 0, totalSize = 0, directories = 0, last = -Infinity;
  const stats = () => ({
    mode, visited, reused, directories, skipped, totalSize, matches: items.length,
    engine: engine ? 'native' : 'node', elapsedMs: Math.round(performance.now() - start),
  });

  // 子目录由枚举器过滤联接和链接；对直接传入的入口另做校验。
  const queue = [];
  await Promise.all(roots.map(async root => {
    try {
      const [resolved, stat] = await Promise.all([
        fs.realpath(root.prefix), fs.lstat(root.prefix, { bigint: true }),
      ]);
      if (!stat.isDirectory() || path.join(resolved, path.sep).toLowerCase() !== root.prefix.toLowerCase()) {
        ++skipped;
        return;
      }
      // Windows 的目录监听会随原目录一起移动，需区分同路径下重新创建的目录。
      root.identity = stat.dev + ':' + stat.ino + ':' + stat.birthtimeNs;
      queue.push(root);
    } catch (err) {
      if (mode === 'large' || err.code !== 'ENOENT') ++skipped;
    }
  }));
  if (mode === 'large' && !queue.length) throw new Error('无法读取所选位置，请重新选择磁盘或文件夹');

  const cache = engine && index.prepare(mode, queue, minSize, options.refresh);
  for (const job of queue) {
    const split = job.prefix.length === 3;
    if (cache && cache.observe(job.prefix, !split)) job.branch = split ? '' : job.prefix;
  }
  // 分批广度优先遍历，保留事件循环处理取消和窗口交互的机会。
  const batchSize = engine ? 512 : 4;
  let head = 0;
  while (head < queue.length && !signal?.aborted) {
    const batch = queue.slice(head, head + batchSize);
    head += batch.length;
    const rows = [];
    const missing = [];
    const keys = [];
    for (let i = 0; i < batch.length; ++i) {
      const job = batch[i];
      if (job.branch && cache.handles.get(job.branch)) {
        keys[i] = job.prefix.toLowerCase();
        rows[i] = cache.rows.get(keys[i]);
      }
      if (rows[i]) ++reused;
      else missing.push(i);
    }
    if (missing.length) {
      const paths = missing.map(i => batch[i].prefix);
      const fresh = engine ? await engine.read(paths, minSize)
        : await Promise.all(paths.map(dir => readFolder(dir, minSize, signal)));
      missing.forEach((i, n) => {
        rows[i] = fresh[n];
        if (keys[i] && cache.handles.size && !rows[i].error) cache.rows.set(keys[i], rows[i]);
      });
    } else if (performance.now() - last > 20) {
      await new Promise(resolve => setImmediate(resolve));
    }
    if (signal?.aborted) break;
    for (let index = 0; index < rows.length; index++) {
      const { prefix, category, depth, description, branch } = batch[index];
      const { dirs, files, count, error } = rows[index];
      visited += count;
      ++directories;
      if (error && error !== 2) ++skipped;
      if (depth > 0) for (const name of dirs) {
        const child = prefix + name + path.sep;
        if (isExcludedPath(child) || entryPoints?.has(child.toLowerCase())) continue;
        const source = branch === '' ? (cache.observe(child) ? child : undefined) : branch;
        queue.push({ prefix: child, category, description, branch: source, depth: depth - 1 });
      }
      for (let n = 0; n < files.length; n += 3) {
        const name = files[n], size = files[n + 1], mtimeMs = files[n + 2];
        // 根目录的分页、休眠等系统文件不属于大文件清理候选。
        if (prefix.length === 3 && name.toLowerCase().endsWith('.sys')) continue;
        const filePath = prefix + name;
        if (prefix.length === 3 && isExcludedPath(filePath)) continue;
        const safety = evaluate(filePath, size, category, { mtimeMs });
        items.push({ id: id + ':' + items.length, name, path: filePath, category, description, size, safety, mtimeMs });
        totalSize += size;
      }
    }
    if (cache && (cache.rows.size > 120000 || items.length > 100000)) cache.stop();
    if (head >= 4096 && head * 2 > queue.length) { queue.splice(0, head); head = 0; }
    if (performance.now() - last >= 90) {
      last = performance.now();
      notify({ ...stats(), currentItem: batch[0].prefix, recent: items.slice(-4) });
    }
  }
  if (signal?.aborted && cache) cache.stop();
  return { ...stats(), items, cancelled: !!signal?.aborted };
}

module.exports = { scan, detectDrives };
