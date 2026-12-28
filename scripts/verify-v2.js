// 只读目录测试。清理、外部 AI 和自动更新使用进程内替身。
const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs/promises');
const { EventEmitter } = require('node:events');
const scanner = require('../electron/scanner');

const autoUpdater = new EventEmitter();
const shell = {
  trashItem: async () => { throw new Error('禁止真实回收'); },
  openPath: async () => { throw new Error('禁止真实打开'); },
};
require.cache[require.resolve('electron')] = { loaded: true, exports: { shell, app: { isPackaged: true } } };
require.cache[require.resolve('electron-updater')] = { loaded: true, exports: { autoUpdater } };
const { createOperations } = require('../electron/operations');
const fileOps = require('../electron/file-operator');
const ai = require('../electron/ai-provider');
const updater = require('../electron/updater');
const folder = path.resolve(__dirname, '../src/assets');
const options = { mode: 'large', folder, minMB: 0 };
const toList = result => result.items.map(f => [f.path, f.size, f.mtimeMs, f.safety]).sort();

test('原生与兼容枚举结果一致，大小及时间戳能通过清理前复核', async () => {
  const native = await scanner.scan(options);
  const compat = await scanner.scan({ ...options, compatible: true });
  if (process.env.REQUIRE_NATIVE) assert.equal(native.engine, 'native');
  assert.ok(native.items.length > 0);
  assert.deepEqual(toList(native), toList(compat));
  assert.equal(native.totalSize, compat.totalSize);
  assert.equal(native.visited, compat.visited);
  assert.ok(native.items.every(f => f.safety !== 'safe'));
  const empty = await scanner.scan({ ...options, minMB: 50 });
  assert.equal(empty.items.length, 0);
});

test('同范围增量刷新、强制重扫和阈值切换，条目完全一致', async () => {
  const original = await scanner.scan(options);
  const refresh = await scanner.scan({ ...options, refresh: true });
  assert.deepEqual(toList(refresh), toList(original));
  if (original.engine === 'native') assert.ok(refresh.reused > 0);
  assert.equal((await scanner.scan(options)).reused, 0);
  const changed = await scanner.scan({ ...options, refresh: true, minMB: 50 });
  assert.equal(changed.reused, 0);
  assert.equal(changed.items.length, 0);
});

test('增量刷新可识别文件增长、新子目录和目录重命名', async t => {
  const { invalidate } = require('../electron/scan-index');
  const root = await fs.mkdtemp(path.join(require('node:os').tmpdir(), 'no-red-disk-'));
  const current = name => path.join(root, name);
  const opts = { mode: 'large', folder: root, refresh: true, minMB: 1024 / 1048576 };
  t.after(async () => {
    invalidate();
    // 测试进程只移除自己刚创建的固定样本。
    for (const file of ['a.tmp', 'new/b.tmp', 'renamed/b.tmp']) {
      await fs.unlink(current(file)).catch(err => { if (err.code !== 'ENOENT') throw err; });
    }
    for (const name of ['new', 'renamed', 'stable', '']) {
      await fs.rmdir(current(name)).catch(err => { if (err.code !== 'ENOENT') throw err; });
    }
  });
  await fs.mkdir(current('stable'));
  await fs.writeFile(current('a.tmp'), 'tiny');
  assert.equal((await scanner.scan(opts)).matches, 0);
  await fs.writeFile(current('a.tmp'), Buffer.alloc(1024));
  await fs.mkdir(current('new'));
  await fs.writeFile(current('new/b.tmp'), Buffer.alloc(2048));
  const settle = () => new Promise(resolve => setTimeout(resolve, 120));
  await settle();
  const grown = await scanner.scan(opts);
  assert.equal(grown.matches, 2);
  assert.equal(grown.totalSize, 3072);
  await fs.rename(current('new'), current('renamed'));
  await fs.writeFile(current('a.tmp'), 'tiny');
  await settle();
  const renamed = await scanner.scan(opts);
  assert.deepEqual(renamed.items.map(i => i.path), [current('renamed/b.tmp')]);
  assert.equal(renamed.totalSize, 2048);
  assert.deepEqual(toList(renamed), toList(await scanner.scan({ ...opts, refresh: false })));
});

test('扫描入口被整目录替换后，即使路径未变也不复用旧目录记录', async t => {
  const parent = await fs.mkdtemp(path.join(require('node:os').tmpdir(), 'no-red-replace-'));
  const first = path.join(parent, 'first');
  const moved = path.join(parent, 'moved');
  t.after(async () => {
    require('../electron/scan-index').invalidate();
    for (const dir of [first, moved]) {
      await fs.unlink(path.join(dir, 'sample.tmp')).catch(err => { if (err.code !== 'ENOENT') throw err; });
      await fs.rmdir(dir).catch(err => { if (err.code !== 'ENOENT') throw err; });
    }
    await fs.rmdir(parent);
  });
  await fs.mkdir(first);
  await fs.writeFile(path.join(first, 'sample.tmp'), '1234');
  const opts = { mode: 'large', folder: first, minMB: 0, refresh: true };
  assert.equal((await scanner.scan(opts)).totalSize, 4);
  assert.equal(path.dirname(first), parent);
  assert.equal(path.dirname(moved), parent);
  await fs.rename(first, moved);
  await fs.mkdir(first);
  await fs.writeFile(path.join(first, 'sample.tmp'), '12345678');
  const result = await scanner.scan(opts);
  assert.equal(result.totalSize, 8);
  assert.equal(result.reused, 0);
});

test('临时目录迁移到其他磁盘时，快速扫描仅访问用户所选盘符', { skip: process.platform !== 'win32' }, async t => {
  const targets = require('../electron/scan-targets');
  targets.push({ category: 'temp', name: '迁移目录', dir: 'Z:\\profile\\Temp' });
  t.after(() => targets.pop());
  const visited = [];
  t.mock.method(fs, 'realpath', async dir => {
    visited.push(dir);
    throw Object.assign(new Error('缺失'), { code: 'ENOENT' });
  });
  await scanner.scan({ mode: 'quick', drives: ['C:\\'], compatible: true });
  assert.ok(visited.length && visited.every(dir => dir.startsWith('C:\\')));
  visited.length = 0;
  await scanner.scan({ mode: 'quick', drives: ['Z:\\'], compatible: true });
  assert.ok(visited.includes('Z:\\profile\\Temp\\'));
  assert.ok(visited.every(dir => dir.startsWith('Z:\\')));
});

test('取消返回明确状态，不污染下次扫描；缺失的目录不能报告为扫描成功', async () => {
  const stop = new AbortController();
  const result = await scanner.scan(options, () => stop.abort(), stop.signal);
  assert.equal(result.cancelled, true);
  const next = await scanner.scan(options);
  assert.equal(next.cancelled, false);
  assert.ok(result.visited < next.visited);
  await assert.rejects(scanner.scan({ ...options, folder: path.join(folder, '__missing__') }), /无法读取/);
});

test('扫描时下钻跟随当前层，取消后编号稳定，失败不覆盖上次地图', async t => {
  const frames = [];
  const ops = createOperations({ get: (_, fallback) => fallback }, (channel, data) => {
    assert.equal(channel, 'scan:progress');
    assert.ok(!('folders' in data));
    frames.push(JSON.parse(data.levelJSON));
  });
  const opts = { mode: 'space', folder: 'D:\\样本' };
  let fail = false;
  t.mock.method(scanner, 'scan', async (options, progress, signal) => {
    const folders = [
      { parent: -1, name: options.folder, size: 10, count: 1, ownSize: 0, ownCount: 0, largeSize: 0 },
      { parent: 0, name: '照片', size: 10, count: 1, ownSize: 10, ownCount: 1, largeSize: 0 },
    ];
    progress({ mode: 'space', totalSize: 10 }, folders);
    if (fail) throw new Error('模拟读取失败');
    const sub = frames[0].children[0];
    assert.deepEqual(ops.spaceLevel(sub.id).current, sub);
    await assert.rejects(ops.inspect(sub.id, true), /当前操作/);
    for (const item of folders) { item.size += 5; ++item.count; }
    folders.push({ parent: 1, name: '去年', size: 5, count: 1, ownSize: 5, ownCount: 1, largeSize: 0 });
    progress({ mode: 'space', totalSize: 15 }, folders);
    ops.cancel('scan');
    return { mode: 'space', folders, items: [], cancelled: signal.aborted };
  });
  const { level, cancelled } = await ops.scan(opts);
  assert.ok(cancelled);
  assert.deepEqual(level, frames[1]);
  assert.equal(level.current.id, frames[0].children[0].id);
  assert.equal(level.ancestors[0].size, 15);
  assert.equal(level.children[0].name, '去年');
  fail = true;
  await assert.rejects(ops.scan(opts), /模拟读取失败/);
  assert.throws(() => ops.spaceLevel(frames[2].current.id), /过期/);
  assert.deepEqual(ops.spaceLevel(level.current.id), level);
});

test('资源管理器只打开当前真实目录，扫描中不改变地图层级', async t => {
  let live;
  const ops = createOperations({}, (_, data) => { live = JSON.parse(data.levelJSON); });
  const open = t.mock.method(shell, 'openPath', async () => '');
  const stat = t.mock.method(fs, 'lstat', async () => ({ isDirectory: () => true, isSymbolicLink: () => false }));
  const resolve = t.mock.method(fs, 'realpath', async dir => dir.toLowerCase());
  const root = { parent: -1, name: 'D:\\', count: 1, size: 100, largeSize: 0, ownSize: 0, ownCount: 0 };
  const folders = [root, { ...root, name: 'E:\\' }, { ...root, parent: 0, name: '样本 & 备份' },
    { ...root, parent: 1, name: 'Program Files' }];
  const opts = { mode: 'space', drives: ['D:\\', 'E:\\'] };
  t.mock.method(scanner, 'scan', async (_, progress) => {
    progress({ mode: 'space' }, folders);
    await ops.openSpaceFolder(live.children[0].id);
    return { mode: 'space', folders };
  });
  const { level } = await ops.scan(opts);
  assert.equal(level.current.virtual, true);
  const sub = ops.spaceLevel(level.children[0].id).children[0];
  const protectedDir = ops.spaceLevel(level.children[1].id).children[0];
  await ops.openSpaceFolder(sub.id);
  assert.deepEqual(open.mock.calls.map(c => c.arguments[0]), ['D:\\', 'D:\\样本 & 备份\\']);
  for (const id of [level.current.id, protectedDir.id, 'more', 'D:\\', sub.id + ' ', { id: sub.id }]) {
    await assert.rejects(ops.openSpaceFolder(id), /目录|文件夹/);
  }
  resolve.mock.mockImplementationOnce(async () => 'E:\\其他');
  await assert.rejects(ops.openSpaceFolder(sub.id), /目录/);
  stat.mock.mockImplementationOnce(async () => ({ isDirectory: () => false, isSymbolicLink: () => false }));
  await assert.rejects(ops.openSpaceFolder(sub.id), /目录/);
  stat.mock.mockImplementationOnce(async () => ({ isDirectory: () => true, isSymbolicLink: () => true }));
  await assert.rejects(ops.openSpaceFolder(sub.id), /目录/);
  stat.mock.mockImplementationOnce(async () => { throw new Error('ENOENT'); });
  await assert.rejects(ops.openSpaceFolder(sub.id), /目录/);
  assert.equal(open.mock.callCount(), 2);
  open.mock.mockImplementationOnce(async () => '系统打开失败');
  await assert.rejects(ops.openSpaceFolder(sub.id), /打开/);
  const pending = ops.openSpaceFolder(sub.id);
  await ops.scan(opts);
  await assert.rejects(pending, /过期/);
  await assert.rejects(ops.openSpaceFolder(sub.id), /过期/);
  assert.equal(open.mock.callCount(), 4);
});

test('实时预览只发送大目录和其余合计，完成后恢复全部目录与相同编号', async t => {
  let preview;
  const ops = createOperations({ get: (_, fallback) => fallback }, (_, data) => {
    preview = JSON.parse(data.levelJSON);
  });
  const children = Array.from({ length: 800 }, (_, i) => ({
    name: String(i), parent: 0, size: i + 1, count: 1, ownSize: i + 1, ownCount: 1, largeSize: 0,
  }));
  const size = children.reduce((sum, c) => sum + c.size, 0);
  const folders = [{ parent: -1, name: 'D:\\', size, count: children.length, ownSize: 0, ownCount: 0, largeSize: 0 }, ...children];
  t.mock.method(scanner, 'scan', async (_, progress) => {
    progress({ mode: 'space', totalSize: size }, folders);
    return { mode: 'space', folders, items: [], cancelled: false };
  });
  const { level } = await ops.scan({ mode: 'space', drives: ['D:\\'] });
  assert.equal(preview.children.length, 241);
  assert.equal(preview.children.at(-1).id, 'more');
  assert.equal(preview.children.at(-1).omitted, 560);
  assert.equal(preview.children.reduce((sum, c) => sum + c.size, 0), size);
  assert.equal(preview.children.reduce((sum, c) => sum + c.count, 0), children.length);
  assert.equal(level.children.length, children.length);
  assert.deepEqual(preview.children.slice(0, 240), level.children.slice(0, 240));
  assert.throws(() => ops.spaceLevel('more'), /过期/);
});

test('空间树只返回当前层，按大小排序，按扫描编号限制文件夹复查范围', async t => {
  const ops = createOperations({ get: (_, fallback) => fallback }, () => {});
  const folders = [
    { name: 'C:\\', parent: -1, size: 2, count: 1, ownSize: 2, ownCount: 1, largeSize: 0 },
    { name: 'D:\\', parent: -1, size: 90000001, count: 50002, ownSize: 0, ownCount: 0, largeSize: 80000000 },
    { name: '空', parent: 1, size: 0, count: 0, ownSize: 0, ownCount: 0, largeSize: 0 },
    { name: '文档', parent: 1, size: 1, count: 1, ownSize: 1, ownCount: 1, largeSize: 0 },
    { name: '下载', parent: 1, size: 90000000, count: 50001, ownSize: 10000000, ownCount: 50000, largeSize: 80000000 },
    { name: '视频', parent: 4, size: 80000000, count: 1, ownSize: 80000000, ownCount: 1, largeSize: 80000000 },
  ];
  const scans = [];
  t.mock.method(scanner, 'scan', async options => {
    scans.push(options);
    return { mode: options.mode, items: [], cancelled: !folders.length, folders: options.mode === 'space' ? folders : undefined };
  });
  const options = { mode: 'space', drives: ['C:\\', 'D:\\'] };
  const result = await ops.scan(options);
  assert.ok(!('folders' in result));
  const { current, children, ancestors } = result.level;
  assert.deepEqual(current, { id: current.id, virtual: true, name: '所选磁盘', size: 90000003,
    count: 50003, ownSize: 0, ownCount: 0, largeSize: 80000000 });
  assert.deepEqual(ancestors, []);
  assert.deepEqual(children.map(f => f.name), ['D:\\', 'C:\\']);
  assert.deepEqual(ops.spaceLevel(current.id), result.level);
  const disk = ops.spaceLevel(children[0].id);
  assert.deepEqual(disk.children.map(f => f.name), ['下载', '文档']);
  const downloads = ops.spaceLevel(disk.children[0].id);
  assert.deepEqual(downloads.ancestors, [current, disk.current]);
  const video = downloads.children[0];
  assert.throws(() => ops.selected([video.id]), /过期/);
  for (const invalid of ['C:\\', video.id + ' ', undefined, { id: video.id }]) {
    assert.throws(() => ops.spaceLevel(invalid), /过期/);
    await assert.rejects(ops.inspect(invalid, true), /过期/);
  }
  await assert.rejects(ops.inspect(current.id, false), /目录|文件夹/);
  await assert.rejects(ops.scan({ mode: 'inspect', folder: 'D:\\伪造路径' }), /过期/);
  await assert.rejects(ops.inspect(children[1].id, true), /盘根/);
  await assert.rejects(ops.inspect(downloads.current.id, true), /缩小/);
  assert.equal(scans.length, 1);
  await ops.inspect(downloads.current.id, false);
  assert.deepEqual(scans.at(-1), { mode: 'inspect', folder: 'D:\\下载', deep: false, offset: 0 });
  await assert.rejects(ops.inspect(downloads.current.id, false, -1), /批次/);
  await assert.rejects(ops.inspect(downloads.current.id, false, 50000), /批次/);
  folders[4].ownCount++;
  const second = await ops.inspect(downloads.current.id, false, 50000);
  assert.equal(second.offset, 50000);
  assert.equal(scans.at(-1).offset, 50000);
  assert.equal((await ops.inspect(video.id, true)).folder, 'D:\\下载\\视频');
  assert.deepEqual(scans.at(-1), { mode: 'inspect', folder: 'D:\\下载\\视频', deep: true });
  await ops.scan(options);
  assert.throws(() => ops.spaceLevel(video.id), /过期/);
  await assert.rejects(ops.inspect(video.id, false), /过期/);
  folders.length = 0;
  const empty = await ops.scan(options);
  assert.equal(empty.cancelled, true);
  assert.equal(empty.level.current.virtual, true);
  assert.deepEqual(empty.level.children, []);
});

test('文件夹复查沿用 AI 保护，回收和还原使空间树失效，重新扫描使旧复查编号失效', async t => {
  const memory = { settings: { createRestorePoint: false } };
  const ops = createOperations({ get: (key, fallback) => memory[key] ?? fallback, set: (key, value) => { memory[key] = value; } }, () => {});
  const options = { mode: 'space', folder: 'D:\\下载' };
  let sequence = 0;
  t.mock.method(scanner, 'scan', async ({ mode }) => {
    if (mode === 'space') return { mode, items: [], folders: [
      { name: 'D:\\下载\\', parent: -1, size: 3, count: 3, ownSize: 3, ownCount: 3, largeSize: 0 },
    ] };
    return { mode, items: ['a', 'b', 'c'].map(name => ({ name, path: 'D:\\下载\\' + name,
      id: ++sequence + ':0', size: 1, mtimeMs: 1, safety: 'caution' })) };
  });
  t.mock.method(ai, 'analyze', async () => [{ safety: 'keep', reason: '受保护' }]);
  const move = t.mock.method(fileOps, 'moveBatchToTrash', async items => items.map(item => ({ ...item, success: true })));
  t.mock.method(fileOps, 'restoreFromTrash', async batch => ({ restored: batch.items.length, failed: 0 }));
  const other = await ops.scan({ mode: 'large' });
  const { current } = (await ops.scan(options)).level;
  assert.equal(current.name, 'D:\\下载\\');
  const first = (await ops.inspect(current.id, false)).items[0];
  const updates = await ops.analyze([first.id]);
  assert.equal(updates[other.items[0].id].safety, 'keep');
  const [a, b, c] = (await ops.inspect(current.id, false)).items;
  assert.throws(() => ops.selected([first.id]), /过期/);
  assert.equal(a.ai.safety, 'keep');
  await assert.rejects(ops.clean([a.id], true), /受保护/);
  await assert.rejects(ops.clean([b.id], false), /确认/);
  assert.deepEqual((await ops.clean([b.id], true)).paths, [b.path]);
  assert.throws(() => ops.spaceLevel(current.id), /过期/);
  assert.throws(() => ops.selected([other.items[1].id]), /过期/);
  assert.throws(() => ops.selected([b.id]), /过期/);
  assert.equal(ops.selected([c.id])[0].path, c.path);
  const next = (await ops.scan(options)).level.current;
  assert.throws(() => ops.selected([c.id]), /过期/);
  assert.equal((await ops.restore()).restored, 1);
  assert.throws(() => ops.spaceLevel(next.id), /过期/);
  const last = (await ops.scan(options)).level.current;
  const rows = (await ops.inspect(last.id, false)).items;
  move.mock.mockImplementation(async items => {
    ops.cancel('clean');
    return [{ ...items[0], success: true }];
  });
  const done = await ops.clean([rows[1].id, rows[2].id], true);
  assert.equal(done.rollback.restored, 1);
  assert.throws(() => ops.spaceLevel(last.id), /过期/);
  assert.equal(ops.selected([rows[2].id])[0].path, c.path);
});

test('同名文件只按扫描编号定位，拒绝自造路径、过期编号和未确认的谨慎项', async t => {
  const store = { get: (key, fallback) => fallback };
  const ops = createOperations(store, () => {});
  assert.throws(() => ops.selected([{ path: 'D:\\Temp\\not-real.tmp' }]), /过期/);
  const first = await ops.scan(options);
  const second = await ops.scan(options);
  assert.throws(() => ops.selected([first.items[0].id]), /过期/);
  const ids = [second.items[0].id];
  await assert.rejects(ops.clean(ids, false), /确认/);
  t.mock.method(fileOps, 'createSystemRestorePoint', async () => ({ success: true }));
  t.mock.method(fileOps, 'moveBatchToTrash', async items => items.map(item => ({ ...item, success: true })));
  t.mock.method(fileOps, 'restoreFromTrash', async batch => ({ restored: batch.items.length, failed: 0 }));
  const done = await ops.clean([...ids, ...ids], true);
  assert.equal(done.paths.length, 1);
  assert.throws(() => ops.selected(ids), /过期/);
  assert.equal((await ops.restore()).restored, 1);
  await assert.rejects(ops.restore(), /没有/);
});

test('真实文件元数据变化或路径重定向时不调用回收站', async t => {
  const trash = t.mock.method(shell, 'trashItem', async () => {});
  const item = (await scanner.scan(options)).items[0];
  assert.equal((await fileOps.moveToTrash({ ...item, size: 0 }, { allowCaution: true })).success, false);
  t.mock.method(fs, 'realpath', async () => 'C:\\Windows\\System32\\other.log');
  assert.equal((await fileOps.moveToTrash(item, { allowCaution: true })).success, false);
  assert.equal(trash.mock.callCount(), 0);
});

test('清理中禁止并行扫描，取消后只回滚本批次实际成功项', async t => {
  const ops = createOperations({ get: () => ({ createRestorePoint: false }) }, () => {});
  const rows = (await ops.scan(options)).items.slice(0, 3);
  t.mock.method(fileOps, 'moveBatchToTrash', async (items, { signal }) => {
    await assert.rejects(ops.scan(options), /当前操作/);
    ops.cancel('clean');
    assert.ok(signal.aborted);
    return [{ ...items[1], success: true }, { ...items[0], success: false, error: '文件占用' }];
  });
  t.mock.method(fileOps, 'restoreFromTrash', async batch => {
    assert.deepEqual(batch.items.map(i => i.path), [rows[1].path]);
    return { restored: 1, failed: 0 };
  });
  const done = await ops.clean(rows.map(f => f.id), true);
  assert.equal(done.cancelled, true);
  assert.equal(done.failed.length, 1);
  assert.equal(done.rollback.restored, 1);
  assert.ok(!ops.busy());
});

test('AI 按编号回填，隐藏用户名，拒绝无效评级，禁止覆盖保护', async t => {
  const config = { mode: 'custom', endpoint: 'https://mock.invalid', model: 'test', apiKey: 'test' };
  let answer = { id: 0, safety: 'keep', reason: '保留' };
  t.mock.method(global, 'fetch', async (_, init) => {
    assert.ok(!init.body.includes('test-person'));
    return { ok: true, json: async () => ({ choices: [{ message: { content: JSON.stringify({ results: [answer] }) } }] }) };
  });
  const item = { path: 'C:\\Users\\test-person\\demo.bin', size: 1000, mtimeMs: 100 };
  assert.equal((await ai.analyze(config, [item]))[0].safety, 'keep');
  const memory = { aiConfig: config };
  const ops = createOperations({ get: (key, fallback) => memory[key] ?? fallback, set: (key, value) => { memory[key] = value; } }, () => {});
  const first = await ops.scan(options);
  const id = first.items[0].id;
  await ops.analyze([id]);
  await assert.rejects(ops.clean([id], true), /受保护/);
  answer = { ...answer, safety: 'safe' };
  assert.equal((await ops.analyze([id]))[id].safety, 'keep');
  const second = await ops.scan(options);
  assert.ok(second.items.find(f => f.path === first.items[0].path).ai);
  answer = { ...answer, safety: 'bad' };
  await assert.rejects(ai.analyze(config, [item]), /评级/);
});

test('停止 AI 分析后释放任务，丢弃延迟到达的结果', async t => {
  const memory = {};
  const ops = createOperations({ get: (_, fallback) => fallback, set: (key, value) => { memory[key] = value; } }, () => {});
  const { items } = await ops.scan(options);
  t.mock.method(ai, 'analyze', async (_, __, signal) => {
    ops.cancel('ai');
    assert.ok(signal.aborted);
    return [{ safety: 'keep', reason: '无效的延迟结果' }];
  });
  await assert.rejects(ops.analyze([items[0].id]), /已停止/);
  assert.equal(memory.aiAnalysisCache, undefined);
  assert.equal(ops.busy(), undefined);
});

test('GitHub 更新只在显式操作后下载和安装，支持失败重试', async () => {
  const states = [];
  updater.init(value => states.push(value.status));
  assert.equal(autoUpdater.autoDownload, false);
  assert.equal(autoUpdater.autoInstallOnAppQuit, false);
  assert.throws(updater.install, /下载完成/);
  autoUpdater.checkForUpdates = async () => { throw Error('离线'); };
  assert.equal((await updater.check()).status, 'error');
  autoUpdater.checkForUpdates = async () => { throw Object.assign(new Error('404'), { code: 'ERR_UPDATER_CHANNEL_FILE_NOT_FOUND' }); };
  assert.match((await updater.check()).message, /latest.yml/);
  autoUpdater.checkForUpdates = async () => autoUpdater.emit('update-available', { version: '2.1.0' });
  assert.equal((await updater.check()).status, 'available');
  autoUpdater.downloadUpdate = async () => {
    autoUpdater.emit('download-progress', { percent: 45.6 });
    assert.equal(updater.get().percent, 46);
    autoUpdater.emit('update-downloaded', { version: '2.1.0' });
  };
  assert.equal((await updater.download()).status, 'ready');
  assert.ok(states.includes('downloading'));
});
