// 只读目录测试。清理、外部 AI 和自动更新使用进程内替身。
const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs/promises');
const { EventEmitter } = require('node:events');
const scanner = require('../electron/scanner');

const autoUpdater = new EventEmitter();
const shell = { trashItem: async () => { throw new Error('禁止真实回收'); } };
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
