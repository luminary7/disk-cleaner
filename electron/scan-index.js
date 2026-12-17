// 两分钟的内存索引。整盘按一级目录分区，单个热目录丢失通知不影响其他分区。
const { watch } = require('node:fs');
const path = require('node:path');
const sessions = new Map();

function invalidate() {
  for (const session of sessions.values()) session.stop();
}

function prepare(mode, roots, minSize, refresh) {
  const key = JSON.stringify([minSize, roots.map(r => [r.prefix, r.depth, r.identity]).sort()]);
  const previous = sessions.get(mode);
  if (previous && refresh && previous.key === key) {
    previous.flush();
    return previous;
  }
  previous?.stop();
  const rows = new Map();
  const dirty = new Set();
  const renamed = new Set();
  const handles = new Map();
  const timer = setTimeout(stop, 120000);
  timer.unref();

  function stop() {
    clearTimeout(timer);
    for (const watcher of handles.values()) watcher?.close();
    handles.clear();
    rows.clear();
    if (sessions.get(mode)?.rows === rows) sessions.delete(mode);
  }

  function flush() {
    // 目录被改名或整体替换时，连同旧的子树一起丢弃。
    for (const prefix of renamed) {
      const row = rows.get(prefix);
      if (row) for (const child of row.dirs) renamed.add(prefix + child.toLowerCase() + path.sep);
      rows.delete(prefix);
    }
    for (const dir of dirty) rows.delete(dir);
    renamed.clear();
    dirty.clear();
  }

  function observe(prefix, recursive = true) {
    if (handles.has(prefix)) return !!handles.get(prefix);
    if (handles.size >= 96 || sessions.get(mode)?.rows !== rows) return false;
    function fail() {
      handles.get(prefix)?.close();
      handles.set(prefix, null);
      if (!recursive) stop();
    }
    try {
      const watcher = watch(prefix, { recursive, persistent: false }, (event, name) => {
        if (!name) return fail();
        if (dirty.size + renamed.size >= 4096) return stop();
        const file = (prefix + name).toLowerCase();
        dirty.add(file.slice(0, file.lastIndexOf(path.sep) + 1));
        if (event === 'rename') {
          renamed.add(file + path.sep);
          // 盘根目录下原位置被替换，原监听句柄将不再对应新目录。
          if (!recursive && handles.has(prefix + name + path.sep)) stop();
        }
      });
      watcher.on('error', fail);
      handles.set(prefix, watcher);
      return true;
    } catch { return false; }
  }

  const index = { key, rows, handles, observe, stop, flush };
  sessions.set(mode, index);
  return index;
}

module.exports = { prepare, invalidate };
