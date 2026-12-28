// 与 Windows 枚举一致，按磁盘文件统计 .asar，避免 Electron 将其展开成虚拟目录。
const fs = process.versions.electron ? require('original-fs').promises : require('node:fs/promises');
const path = require('node:path');
const { promisify } = require('node:util');
const targets = require('./scan-targets');
const index = require('./scan-index');
const { isExcludedPath, evaluate } = require('./rule-engine');

const LARGE_SIZE = 50 * 1048576;
const INSPECT_LIMIT = 50000;
const systemRoot = (process.env.SystemDrive || 'C:') + '\\';
let native;
if (process.platform === 'win32') {
  try {
    const binding = require(process.resourcesPath && !process.defaultApp
      ? path.join(process.resourcesPath, 'directory.node')
      : '../native/build/Release/directory.node');
    native = { read: promisify(binding.read), drives: promisify(binding.drives) };
    if (binding.summarize) native.summarize = promisify(binding.summarize);
    if (binding.readPage) native.readPage = promisify(binding.readPage);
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
async function readFolder(dir, minSize, signal, space, budget) {
  const row = { dirs: [], files: [], count: 0, error: 0 };
  if (space) row.size = row.largeSize = 0;
  try {
    let entries;
    if (budget) {
      // 查看明细时分批读取目录项，单个超大目录也不能一次装入内存。
      entries = [];
      for await (const entry of await fs.opendir(dir, { bufferSize: 256 })) {
        if (signal?.aborted || budget.remaining < 0) break;
        if (budget.offset !== undefined) {
          if (!entry.isFile() || excludedAtRoot(dir, entry.name)) continue;
          if (budget.offset > 0) { --budget.offset; continue; }
        }
        if (entry.isFile() && --budget.remaining < 0) break;
        entries.push(entry);
      }
      if (budget.offset !== undefined) row.hasMore = budget.remaining < 0;
      else if (budget.remaining < 0) return row;
    } else entries = await fs.readdir(dir, { withFileTypes: true });
    for (let i = 0; i < entries.length && !signal?.aborted; i += 12) {
      await Promise.all(entries.slice(i, i + 12).map(async entry => {
        if (entry.isDirectory()) return row.dirs.push(entry.name);
        if (!entry.isFile()) return;
        if (!space) ++row.count;
        try {
          const stat = await fs.lstat(dir + entry.name);
          if (!stat.isFile()) return;
          if (space) {
            ++row.count;
            if (dir.length !== 3) {
              row.size += stat.size;
              if (stat.size >= LARGE_SIZE) row.largeSize += stat.size;
              return;
            }
          }
          if (space || stat.size >= minSize) row.files.push(entry.name, stat.size, stat.mtimeMs);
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
  if (mode === 'inspect' && (!folder || (deep && path.resolve(folder) === path.parse(folder).root))) {
    throw new Error('请先进入具体文件夹，再查看其中的全部文件');
  }
  if (folder) add(folder, 'large-file', '指定文件夹', mode === 'inspect' && !deep ? 0 : Infinity);
  else for (const drive of drives) {
    if (mode === 'space') add(drive, 'large-file', '目录占用', Infinity);
    else if (mode === 'large') add(drive, 'large-file', '大文件', deep ? Infinity : 7);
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

function excludedAtRoot(prefix, name) {
  return prefix.length === 3 && (name.toLowerCase().endsWith('.sys') || isExcludedPath(prefix + name));
}

let sequence = 0;
async function scan(options, notify = () => {}, signal) {
  const start = performance.now();
  const mode = options.mode;
  const space = mode === 'space', inspect = mode === 'inspect';
  const offset = inspect && !options.deep ? options.offset : undefined;
  const paged = offset !== undefined;
  if (paged && (!Number.isSafeInteger(offset) || offset < 0)) throw new Error('文件批次无效');
  const minSize = space ? LARGE_SIZE : inspect ? 0 : mode === 'large' ? (options.minMB ?? 50) * 1048576 : 1024;
  const roots = getRoots(options);
  // 盘根在 JS 中先排除系统文件再分页，防止系统文件占用名额。旧模块按接口能力回退。
  const supported = paged ? native?.readPage && roots[0]?.prefix.length !== 3 : !(space || inspect) || native?.summarize;
  const engine = native && !options.compatible && supported ? native : null;
  const entryPoints = mode === 'quick' ? new Set(roots.map(root => root.prefix.toLowerCase())) : null;
  const id = ++sequence;
  const items = [];
  const folders = space ? [] : undefined;
  let hasMore = false, showedChild = false;
  let reused = 0, visited = 0, skipped = 0, totalSize = 0, directories = 0, last = -Infinity;
  const stats = () => ({
    mode, visited, reused, directories, skipped, totalSize, matches: space ? visited : items.length,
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
      if (mode !== 'quick' || err.code !== 'ENOENT') ++skipped;
    }
  }));
  if (mode !== 'quick' && !queue.length) throw new Error('无法读取所选位置，请重新选择磁盘或文件夹');

  const cache = engine && !inspect && index.prepare(mode, queue, minSize, options.refresh);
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
      const budget = inspect ? { remaining: INSPECT_LIMIT - items.length, offset } : null;
      let fresh;
      if (!engine) fresh = await Promise.all(paths.map(dir => readFolder(dir, minSize, signal, space, budget)));
      else if (space) fresh = await engine.summarize(paths, LARGE_SIZE);
      else if (paged) fresh = await engine.readPage(paths, offset, INSPECT_LIMIT);
      else if (inspect) fresh = await engine.read(paths, 0, budget.remaining);
      else fresh = await engine.read(paths, minSize);
      if (paged) hasMore = fresh[0].hasMore;
      else if (inspect && (!fresh || budget.remaining < 0)) {
        throw new Error('文件超过 50,000 个，请进入子文件夹缩小范围后再查看');
      }
      missing.forEach((i, n) => {
        rows[i] = fresh[n];
        if (keys[i] && cache.handles.size && !rows[i].error) cache.rows.set(keys[i], rows[i]);
      });
    } else if (performance.now() - last > 20) {
      await new Promise(resolve => setImmediate(resolve));
    }
    if (signal?.aborted) break;
    for (let index = 0; index < rows.length; index++) {
      const { prefix, category, depth, description, branch, parent = -1, name = prefix } = batch[index];
      const { dirs, files, error } = rows[index];
      let { count, size, largeSize } = rows[index];
      const folderIndex = folders?.length;
      if (space) {
        // 盘根文件与普通扫描共用排除规则。缓存仅保存直属统计，子树汇总另算。
        for (let n = 0; n < files.length; n += 3) {
          if (excludedAtRoot(prefix, files[n])) { --count; continue; }
          size += files[n + 1];
          if (files[n + 1] >= LARGE_SIZE) largeSize += files[n + 1];
        }
        folders.push({ name, parent, size, count, ownSize: size, ownCount: count, largeSize });
        totalSize += size;
        // 每个目录只将直属统计加到祖先一次，任何一帧都可直接查询当前子树。
        if (count && parent !== -1) {
          for (let i = parent; i !== -1; i = folders[i].parent) {
            folders[i].size += size;
            folders[i].count += count;
            folders[i].largeSize += largeSize;
          }
          if (!showedChild) { showedChild = true; last = -Infinity; }
        }
      }
      visited += count;
      ++directories;
      if (error && error !== 2) ++skipped;
      if (depth > 0) for (const name of dirs) {
        const child = prefix + name + path.sep;
        if (isExcludedPath(child) || entryPoints?.has(child.toLowerCase())) continue;
        const source = branch === '' ? (cache.observe(child) ? child : undefined) : branch;
        const job = { prefix: child, category, description, branch: source, depth: depth - 1 };
        if (space) { job.name = name; job.parent = folderIndex; }
        queue.push(job);
      }
      if (space) continue;
      for (let n = 0; n < files.length; n += 3) {
        const name = files[n], size = files[n + 1], mtimeMs = files[n + 2];
        // 根目录的分页、休眠等系统文件不属于大文件清理候选。
        if (excludedAtRoot(prefix, name)) continue;
        const filePath = prefix + name;
        const safety = evaluate(filePath, size, category, { mtimeMs });
        items.push({ id: id + ':' + items.length, name, path: filePath, category, description, size, safety, mtimeMs });
        totalSize += size;
      }
    }
    if (cache && (cache.rows.size > 120000 || items.length > 100000)) cache.stop();
    if (head >= 4096 && head * 2 > queue.length) { queue.splice(0, head); head = 0; }
    if (performance.now() - last >= (space ? 200 : 90)) {
      last = performance.now();
      // 目录树只作为主进程回调的第二个参数，不随进度对象跨进程传输。
      notify({ ...stats(), currentItem: batch[0].prefix, recent: items.slice(-4) }, folders);
    }
  }
  if (signal?.aborted && cache) cache.stop();
  return { ...stats(), items, ...(space && { folders }), ...(paged && { hasMore }), cancelled: !!signal?.aborted };
}

module.exports = { scan, detectDrives, INSPECT_LIMIT };
