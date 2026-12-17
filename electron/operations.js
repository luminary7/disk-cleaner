const scanner = require('./scanner');
const { invalidate } = require('./scan-index');
const fileOps = require('./file-operator');
const ai = require('./ai-provider');

function createOperations(store, send) {
  const sessions = { quick: new Map(), large: new Map() };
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
      const item = sessions.quick.get(id) || sessions.large.get(id);
      if (!item) throw new Error('结果已过期，请重新扫描');
      paths.set(item.path, item);
    }
    return [...paths.values()];
  }

  function scan(options) {
    return run('scan', async signal => {
      const result = await scanner.scan(options, data => send('scan:progress', data), signal);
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
    scan, clean, restore, analyze, clearCache, selected,
    busy: () => job?.kind,
    cancel: kind => { if (job?.kind === kind) job.controller.abort(); },
  };
}

module.exports = { createOperations };
