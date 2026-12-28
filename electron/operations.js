const path = require('node:path').win32;
const fs = process.versions.electron ? require('original-fs').promises : require('node:fs/promises');
const { shell } = require('electron');
const { isExcludedPath } = require('./rule-engine');
const scanner = require('./scanner');
const { invalidate } = require('./scan-index');
const fileOps = require('./file-operator');
const ai = require('./ai-provider');
const { collectCandidates } = require('./space-candidates');

// 广度遍历按父目录连续追加同级节点，仅索引上次预览以后新增的目录。
function indexSpace(folders, version) {
  const first = [-1];
  const root = folders.length && folders[1]?.parent !== -1 ? 0 : -1;
  const prefix = 'space:' + version + ':';
  function childrenOf(index) {
    for (let i = first.length - 1; i < folders.length; ++i) {
      const key = folders[i].parent + 1;
      if (first[key] === -1) first[key] = i;
      first.push(-1);
    }
    const indices = [];
    for (let i = first[index + 1]; folders[i]?.parent === index; ++i) {
      if (folders[i].count) indices.push(i);
    }
    return indices.sort((a, b) => folders[b].size - folders[a].size);
  }
  function node(index) {
    if (index === -1) {
      const virtual = { id: prefix + index, virtual: true, name: '所选磁盘', size: 0, count: 0, ownSize: 0, ownCount: 0, largeSize: 0 };
      for (const row of folders) {
        if (row.parent !== -1) break;
        virtual.size += row.size;
        virtual.count += row.count;
        virtual.largeSize += row.largeSize;
      }
      return virtual;
    }
    const { parent, ...data } = folders[index];
    return { id: prefix + index, ...data };
  }
  return { folders, childrenOf, root, prefix, node, view: prefix + root };
}

function createOperations(store, send) {
  const sessions = { quick: new Map(), large: new Map(), inspect: new Map() };
  let space = null, version = 0;
  let job = null;
  let lastBatch = null;

  async function run(kind, task) {
    if (job) throw new Error('请先完成当前操作');
    job = { kind, controller: new AbortController() };
    try { return await task(job.controller.signal); }
    finally { job = null; }
  }

  // 渲染进程只提交编号，路径、大小、评级和修改时间来自主进程的同一份扫描记录。
  function selected(ids) {
    if (!Array.isArray(ids) || !ids.length) throw new Error('请先选择文件');
    const paths = new Map();
    for (const id of ids) {
      const item = sessions.quick.get(id) || sessions.large.get(id) || sessions.inspect.get(id);
      if (!item) throw new Error('结果已过期，请重新扫描');
      paths.set(item.path, item);
    }
    return [...paths.values()];
  }

  function findFolder(id) {
    const index = space && typeof id === 'string' ? Number(id.slice(space.prefix.length)) : NaN;
    if (!space || id !== space.prefix + index || (index !== space.root && !space.folders[index]?.count)) {
      throw new Error('目录结果已过期，请重新扫描');
    }
    const ancestors = [];
    for (let i = index; i !== space.root;) {
      i = space.folders[i].parent;
      ancestors.push(space.node(i));
    }
    return { index, current: space.node(index), ancestors: ancestors.reverse() };
  }

  function folderPath(id) {
    const { index, current, ancestors } = findFolder(id);
    if (current.virtual) throw new Error('请先选择一个磁盘或文件夹');
    const folder = path.join(...ancestors.filter(f => !f.virtual).map(f => f.name), current.name);
    if (!/^[a-z]:\\/i.test(folder) || isExcludedPath(folder)) throw new Error('请选择可访问的本机目录');
    return { index, current, folder };
  }

  async function checkedFolder(id) {
    const snapshot = space;
    const target = folderPath(id);
    const { folder } = target;
    const [stat, resolved] = await Promise.all([fs.lstat(folder), fs.realpath(folder)])
      .catch(() => { throw new Error('目录已不存在或无法访问，请重新扫描'); });
    if (space !== snapshot) throw new Error('目录结果已过期，请重新扫描');
    if (!stat.isDirectory() || stat.isSymbolicLink() || isExcludedPath(resolved) ||
        path.join(resolved, '\\').toLowerCase() !== path.join(folder, '\\').toLowerCase()) {
      throw new Error('目录已变化或指向其他位置，请重新扫描');
    }
    return target;
  }

  async function openSpaceFolder(id) {
    const { folder } = await checkedFolder(id);
    // 保留目录分隔符，不把同路径的普通文件交给关联程序。
    const error = await shell.openPath(path.join(folder, '\\'));
    if (error) throw new Error('无法打开目录，请检查权限或重新扫描');
  }

  // 先在本机取样。预览只给出分组摘要，文件清单留在当前地图的快照中。
  function prepareSpaceAI(id, ownOnly) {
    return run('scan', async signal => {
      const { index, folder } = await checkedFolder(id);
      const result = await collectCandidates({
        folders: space.folders, index, folder, ownOnly, cache: store.get('aiAnalysisCache', {}),
      }, data => send('scan:progress', data), signal);
      const prefix = 'group:' + ++version + ':';
      space.candidates = new Map();
      const groups = result.groups.map(({ path, kind, items }, i) => {
        const summary = { id: prefix + i, path, kind, count: items.length,
          size: items.reduce((total, f) => total + f.size, 0),
          newest: items.reduce((time, f) => Math.max(time, f.mtimeMs || 0), 0) };
        space.candidates.set(summary.id, { summary, items });
        return summary;
      });
      return { ...result, groups, folder, ownOnly, partial: result.partial || space.partial };
    });
  }

  function analyzeSpace(ids) {
    return run('ai', async signal => {
      if (!Array.isArray(ids) || !ids.length || ids.length > 20 || new Set(ids).size !== ids.length) {
        throw new Error('请选择有效的分析分组');
      }
      const groups = ids.map(id => {
        const group = space?.candidates?.get(id);
        if (!group) throw new Error('分析清单已过期，请重新选择目录');
        return group;
      });
      const advice = await ai.suggestCleanup(store.get('aiConfig', {}), groups.map(g => g.summary), signal);
      if (signal.aborted) throw new Error('已停止 AI 分析');
      // 模型只建议哪些组值得复核。文件编号与风险仍来自本机扫描，清理走原有确认流程。
      sessions.inspect.clear();
      space.candidates = null;
      return groups.map(({ summary, items }, i) => {
        const result = { ...summary, ...advice[i] };
        if (result.recommend) {
          result.items = items;
          for (const item of items) sessions.inspect.set(item.id, item);
        }
        return result;
      });
    });
  }

  function spaceLevel(id) {
    const { index, current, ancestors } = findFolder(id);
    space.view = id;
    const rows = space.childrenOf(index);
    // 限制实时预览的传输量，合并项没有可操作的目录编号。
    const limit = space.live ? 240 : rows.length;
    const children = rows.slice(0, limit).map(space.node);
    if (rows.length > limit) {
      const omitted = rows.length - limit;
      const more = { id: 'more', name: '其余 ' + omitted + ' 个目录', omitted, size: 0, count: 0, largeSize: 0, ownSize: 0, ownCount: 0 };
      for (let i = limit; i < rows.length; ++i) {
        const item = space.folders[rows[i]];
        more.size += item.size;
        more.count += item.count;
        more.largeSize += item.largeSize;
      }
      children.push(more);
    }
    return { current, ancestors, children };
  }

  async function scanSpace(options, signal) {
    const previous = space;
    function level(folders, live) {
      if (space === previous) space = indexSpace(folders, ++version);
      space.live = live;
      return spaceLevel(space.view);
    }
    try {
      const { folders, ...summary } = await scanner.scan(options, (data, rows) => {
        send('scan:progress', { ...data, levelJSON: JSON.stringify(level(rows, true)) });
      }, signal);
      const final = level(folders, false);
      space.partial = !!summary.cancelled || summary.skipped > 0;
      sessions.inspect.clear();
      return { ...summary, level: final };
    } catch (error) {
      space = previous;
      throw error;
    }
  }

  function scan(options) {
    return run('scan', async signal => {
      if (options.mode === 'space') return scanSpace(options, signal);
      if (options.mode === 'inspect') {
        const { current, folder } = folderPath(options.id);
        const deep = options.deep === true;
        if (deep && folder === path.parse(folder).root) throw new Error('磁盘根目录只能查看本层文件');
        if (deep && current.count > scanner.INSPECT_LIMIT) {
          throw new Error('文件超过 5 万个，请缩小范围后再查看');
        }
        const offset = options.offset ?? 0;
        if (!Number.isSafeInteger(offset) || offset < 0 || offset % scanner.INSPECT_LIMIT || (offset && (deep || offset >= current.ownCount))) {
          throw new Error('无效的文件批次，请刷新地图');
        }
        options = { mode: 'inspect', folder, deep, ...(!deep && { offset }) };
      }
      const result = await scanner.scan(options, data => send('scan:progress', data), signal);
      if (options.mode === 'inspect') {
        result.folder = options.folder;
        result.offset = options.offset;
        space.candidates = null;
      }
      const cache = store.get('aiAnalysisCache', {});
      const session = new Map();
      for (const item of result.items) {
        const entry = cache[item.path];
        if (entry?.size === item.size && entry.mtimeMs === item.mtimeMs) item.ai = entry.result;
        session.set(item.id, item);
      }
      sessions[options.mode] = session;
      return result;
    });
  }

  function clean(ids, confirmCaution) {
    return run('clean', async signal => {
      const items = selected(ids);
      const progress = (current, total, currentItem) => send('clean:progress', { current, total, currentItem });
      const caution = items.some(f => f.safety === 'caution' || f.ai?.safety === 'caution');
      if (items.some(f => f.safety === 'keep' || f.ai?.safety === 'keep')) throw new Error('所选文件包含受保护项');
      if (caution && confirmCaution !== true) throw new Error('请确认谨慎项');
      let restorePoint;
      if (caution && store.get('settings', {}).createRestorePoint !== false) {
        progress(0, items.length, '正在尝试创建系统还原点');
        restorePoint = await fileOps.createSystemRestorePoint();
      }
      const start = Date.now();
      const results = await fileOps.moveBatchToTrash(items, { signal, allowCaution: confirmCaution === true }, progress);
      const moved = results.filter(row => row.success);
      const failed = results.filter(row => !row.success).map(({ name, error }) => ({ name, error }));
      const paths = moved.map(row => row.path);
      const removed = new Set(paths);
      for (const session of Object.values(sessions)) {
        for (const [id, item] of session) if (removed.has(item.path)) session.delete(id);
      }
      let rollback;
      if (moved.length) {
        invalidate();
        space = null;
        lastBatch = { items: moved, start, end: Date.now() };
        if (signal.aborted) {
          progress(moved.length, items.length, '正在尝试还原本次已回收的文件');
          rollback = await fileOps.restoreFromTrash(lastBatch);
          lastBatch = null;
        }
      }
      return { paths, failed, cancelled: signal.aborted, rollback, restorePoint,
        bytes: moved.reduce((sum, file) => sum + file.size, 0) };
    });
  }

  function restore() {
    return run('restore', async () => {
      if (!lastBatch) throw new Error('没有可撤销的清理记录');
      const result = await fileOps.restoreFromTrash(lastBatch);
      invalidate();
      space = null;
      lastBatch = null;
      return result;
    });
  }

  function analyze(ids) {
    return run('ai', async signal => {
      const items = selected(ids);
      if (items.length > 20) throw new Error('每次最多分析 20 个文件');
      const results = await ai.analyze(store.get('aiConfig', {}), items, signal);
      if (signal.aborted) throw new Error('已停止 AI 分析');
      const cache = { ...store.get('aiAnalysisCache', {}) };
      const changed = new Map();
      items.forEach((file, i) => {
        const result = file.ai?.safety === 'keep' ? file.ai : results[i];
        cache[file.path] = { result, size: file.size, mtimeMs: file.mtimeMs };
        changed.set(file.path, file);
      });
      store.set('aiAnalysisCache', cache);
      if (space) space.candidates = null;
      const updates = {};
      for (const session of Object.values(sessions)) for (const item of session.values()) {
        const file = changed.get(item.path);
        if (file && file.size === item.size && file.mtimeMs === item.mtimeMs) {
          updates[item.id] = item.ai = cache[item.path].result;
        }
      }
      return updates;
    });
  }

  function clearCache() {
    if (job) throw new Error('请先完成当前操作');
    store.set('aiAnalysisCache', {});
    for (const session of Object.values(sessions)) for (const item of session.values()) delete item.ai;
  }

  return {
    scan, spaceLevel, openSpaceFolder, prepareSpaceAI, analyzeSpace,
    inspect: (id, deep, offset) => scan({ mode: 'inspect', id, deep, offset }),
    clean, restore, analyze, clearCache, selected,
    busy: () => job?.kind,
    cancel: kind => { if (job?.kind === kind) job.controller.abort(); },
  };
}

module.exports = { createOperations };
