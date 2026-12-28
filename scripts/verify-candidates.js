// 只检查独立样本和模拟扫描，不访问外部 AI 或调用清理操作。
const { test } = require('node:test');
const assert = require('node:assert/strict');
const os = require('node:os');
const path = require('node:path');
const fs = require('node:fs/promises');
const scanner = require('../electron/scanner');
const { collectCandidates } = require('../electron/space-candidates');

test('小目录按位置、类别和时间分组，保留扫描编号，排除保护项和匹配的 AI 谨慎项', async t => {
  const folder = await fs.mkdtemp(path.join(os.tmpdir(), 'map-ai-'));
  const files = ['a.tmp', 'b.tmp', 'new.tmp', 'old.log', 'stale.log', 'policy.tmp', 'zero.tmp',
    'hello.docx', 'data.db', 'Cache/key.pem', 'Cache/b.tmp', '.ssh/hidden.log', 'installer.msi', 'uninstaller.exe'];
  t.after(async () => {
    for (const name of files) await fs.unlink(path.join(folder, name));
    for (const name of ['Cache', '.ssh', '']) await fs.rmdir(path.join(folder, name));
  });
  await fs.mkdir(path.join(folder, 'Cache'));
  await fs.mkdir(path.join(folder, '.ssh'));
  const old = new Date(Date.now() - 10 * 86400000);
  for (const name of files) {
    const file = path.join(folder, name);
    await fs.writeFile(file, name === 'zero.tmp' ? '' : 'sample');
    if (name !== 'new.tmp') await fs.utimes(file, old, old);
  }
  const cache = {};
  for (const [name, safety] of [['old.log', 'keep'], ['policy.tmp', 'caution'], ['stale.log', 'keep']]) {
    const file = path.join(folder, name);
    const { size, mtimeMs } = await fs.lstat(file);
    cache[name === 'old.log' ? file.toUpperCase() : file] = {
      size, mtimeMs: name === 'stale.log' ? 0 : mtimeMs, result: { safety },
    };
  }
  const opts = { folder, folders: [{ count: files.length, ownCount: files.length - 3 }], index: 0, cache };
  const scan = t.mock.method(scanner, 'scan');
  const result = await collectCandidates(opts);
  const snapshot = (await scan.mock.calls[0].result).items;
  assert.equal(scan.mock.calls[0].arguments[0].deep, true);
  assert.equal(result.visited, files.length);
  assert.equal(result.cancelled, false);
  assert.equal(result.partial, false);
  const items = result.groups.flatMap(group => group.items);
  assert.deepEqual(items.map(f => path.relative(folder, f.path)).sort(),
    ['a.tmp', 'b.tmp', 'new.tmp', 'stale.log', path.join('Cache', 'b.tmp'), 'installer.msi'].sort());
  assert.ok(items.every(f => snapshot.includes(f) && f.safety === 'caution'));
  assert.ok(result.groups.every(g => g.kind && g.items.every(f => g.path === path.dirname(f.path))));
  const group = result.groups.find(g => g.items.some(f => f.name === 'a.tmp'));
  assert.deepEqual(group.items.map(f => f.name).sort(), ['a.tmp', 'b.tmp']);
  const own = await collectCandidates({ ...opts, ownOnly: true });
  assert.ok(own.groups.every(g => g.path === folder));
  assert.equal(scan.mock.calls[1].arguments[0].deep, false);
});

function sampleItem(dir, size) {
  return { id: dir, name: 'trace.log', path: path.win32.join(dir, 'trace.log'),
    category: 'large-file', safety: 'caution', size, mtimeMs: 1 };
}

test('整盘只读限定数量的直属目录，优先缓存和大目录，排除其他盘与高风险路径', async t => {
  const folder = 'D:\\';
  const folders = [
    { parent: -1, name: 'C:\\', count: 1, ownSize: 10000, ownCount: 1 },
    { parent: -1, name: folder, count: 90000, ownSize: 0, ownCount: 0 },
    { parent: 0, name: 'Cache', ownSize: 20000, ownCount: 1 },
    { parent: 1, name: 'Profile', ownSize: 0, ownCount: 0 },
    { parent: 1, name: 'node_modules', ownSize: 9999, ownCount: 1 },
    ...Array.from({ length: 40 }, (_, i) => ({ parent: 1, name: 'data' + i, ownSize: 10 + i, ownCount: 1 })),
    { parent: 3, name: 'Cache', ownSize: 0, ownCount: 0 },
    { parent: 45, name: '分片', ownSize: 2, ownCount: 1 },
  ];
  const scan = t.mock.method(scanner, 'scan', async (opts, notify) => {
    assert.equal(opts.mode, 'inspect');
    assert.equal(opts.deep, false);
    assert.equal(opts.offset, 0);
    const result = { visited: 1, skipped: 0, directories: 1, matches: 1, totalSize: 2, items: [sampleItem(opts.folder, 2)] };
    notify({ ...result, mode: 'inspect', recent: [], currentItem: opts.folder });
    return result;
  });
  const progress = [];
  const result = await collectCandidates({ folder, folders, index: 1 }, data => progress.push(data.visited));
  assert.equal(result.partial, true);
  assert.equal(result.groups.length, 20);
  assert.equal(result.visited, 20);
  assert.equal(scan.mock.callCount(), 20);
  assert.equal(result.groups[0].path, 'D:\\Profile\\Cache\\分片');
  assert.ok(result.groups.some(group => group.path === 'D:\\data39'));
  assert.ok(result.groups.every(group => group.path.startsWith(folder) && !group.path.includes('node_modules')));
  assert.equal(progress.at(-1), 20);
});

test('不向下递归超大目录，最多保留五万条，部分结果和取消均有明确状态', async t => {
  const folder = 'D:\\样本';
  const opts = { folder, index: 0, folders: [
    { name: folder, parent: -1, count: 80000, ownCount: 65000, ownSize: 80000 },
    { name: 'other', parent: 0, count: 15000, ownCount: 15000, ownSize: 15000 },
  ] };
  const scan = t.mock.method(scanner, 'scan', async options => {
    assert.deepEqual(options, { mode: 'inspect', folder, deep: false, offset: 0 });
    return { visited: 50000, skipped: 1, hasMore: true, items: [sampleItem(folder, 7000)] };
  });
  const result = await collectCandidates(opts);
  assert.equal(scan.mock.callCount(), 1);
  assert.equal(result.visited, 50000);
  assert.equal(result.groups.length, 1);
  assert.equal(result.skipped, 1);
  assert.equal(result.partial, true);
  const controller = new AbortController();
  scan.mock.mockImplementation(async () => {
    controller.abort();
    return { visited: 101, skipped: 0, cancelled: true, items: [sampleItem(folder, 100)] };
  });
  const stopped = await collectCandidates(opts, undefined, controller.signal);
  assert.ok(stopped.cancelled && stopped.partial);
  assert.deepEqual(stopped.groups, []);
  assert.equal(scan.mock.callCount(), 2);
});

test('同一子树产生的组也按优先级和大小截取前 20 组', async t => {
  const items = Array.from({ length: 25 }, (_, i) => sampleItem('D:\\demo\\' + i, i + 1));
  t.mock.method(scanner, 'scan', async () => ({ visited: 25, skipped: 0, items }));
  const result = await collectCandidates({ folder: 'D:\\demo', index: 0, folders: [{ count: 25 }] });
  assert.equal(result.groups.length, 20);
  assert.equal(result.groups[0].items[0].size, 25);
  assert.equal(result.partial, true);
});

test('大范围跳过已消失的临时目录，不多读超出剩余额度的目录，仍保留其他可用组', async t => {
  const folder = 'D:\\样本';
  const folders = [
    { parent: -1, count: 60020, ownCount: 0, ownSize: 0 },
    { parent: 0, name: 'Temp', ownCount: 19, ownSize: 180 },
    { parent: 0, name: 'files', ownCount: 40000, ownSize: 200000 },
    { parent: 0, name: 'more', ownCount: 20000, ownSize: 130000 },
    { parent: 0, name: 'other', ownCount: 1, ownSize: 100 },
  ];
  const scans = [];
  t.mock.method(scanner, 'scan', async ({ folder }) => {
    const name = path.win32.basename(folder);
    scans.push(name);
    if (name === 'Temp') throw new Error('无法读取所选位置，请重新选择磁盘或文件夹');
    return { visited: name === 'files' ? 40000 : 1, skipped: 0, items: [sampleItem(folder, 100)] };
  });
  const result = await collectCandidates({ folders, index: 0, folder });
  assert.deepEqual(scans, ['Temp', 'files', 'other']);
  assert.equal(result.skipped, 1);
  assert.equal(result.visited, 40001);
  assert.equal(result.groups.length, 2);
  assert.ok(result.partial);
});
