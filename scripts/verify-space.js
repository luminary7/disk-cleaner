// 只在独立样本或模拟磁盘上比较目录统计、明细和刷新。
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { scan, INSPECT_LIMIT } = require('../electron/scanner');
const { invalidate } = require('../electron/scan-index');

const threshold = 50 * 1048576;
const files = result => result.items.map(f => [f.path, f.size, f.mtimeMs, f.safety]).sort();

async function sample(t) {
  const folder = await fs.mkdtemp(path.join(os.tmpdir(), 'no-red-space-'));
  const dirs = [folder], created = [];
  t.after(async () => {
    invalidate();
    for (const file of created) await fs.unlink(file);
    for (const dir of dirs.reverse()) await fs.rmdir(dir);
  });
  async function add(dir, name, bytes) {
    const file = path.join(dir, name);
    await fs.writeFile(file, '');
    created.push(file);
    await fs.truncate(file, bytes);
  }
  await add(folder, '空.txt', 0);
  await add(folder, '普通.txt', 15);
  let dir = folder;
  for (let depth = 1; depth <= 9; ++depth) {
    dir = path.join(dir, '第' + depth + '层');
    await fs.mkdir(dir);
    dirs.push(dir);
  }
  await add(dirs[1], '分片.bin', 2048);
  await add(dirs[1], '数据库.db', 32);
  await add(dir, '恰好达标.bin', threshold);
  const link = path.join(folder, '目录链接');
  await fs.symlink(dirs[1], link, 'junction');
  created.push(link);
  return folder;
}

test('目录扫描跨过七层，计入零字节与小文件，阈值含 50 MiB，跳过目录链接', async t => {
  const folder = await sample(t);
  const opts = { mode: 'space', drives: [folder] };
  const result = await scan(opts);
  const compat = await scan({ ...opts, compatible: true });
  if (process.env.REQUIRE_NATIVE) assert.equal(result.engine, 'native');
  assert.deepEqual(result.items, []);
  assert.equal(result.matches, 5);
  assert.equal(result.totalSize, threshold + 2095);
  assert.equal(result.folders.length, 10);
  assert.deepEqual(result.folders[0], {
    name: path.join(folder, path.sep), parent: -1, size: threshold + 2095,
    count: 5, ownSize: 15, ownCount: 2, largeSize: threshold,
  });
  assert.deepEqual(result.folders[1], {
    name: '第1层', parent: 0, size: threshold + 2080,
    count: 3, ownSize: 2080, ownCount: 2, largeSize: threshold,
  });
  assert.deepEqual(compat.folders, result.folders);
  const refresh = await scan({ ...opts, refresh: true });
  if (result.engine === 'native') assert.ok(refresh.reused > 0);
  assert.deepEqual(refresh.folders, result.folders);
  await fs.truncate(path.join(folder, '第1层', '分片.bin'), 4096);
  await new Promise(resolve => setTimeout(resolve, 120));
  const changed = await scan({ ...opts, refresh: true });
  assert.equal(changed.totalSize, result.totalSize + 2048);
  assert.deepEqual(changed.folders, (await scan(opts)).folders);
});

test('查看文件支持本层和递归，编号与分级复用大文件规则，不复用旧明细', async t => {
  const folder = await sample(t);
  const opts = { mode: 'inspect', folder, deep: false };
  const own = await scan(opts);
  assert.equal(own.matches, 2);
  assert.equal(own.totalSize, 15);
  const deep = await scan({ ...opts, deep: true });
  assert.equal(deep.matches, 5);
  assert.equal(deep.totalSize, threshold + 2095);
  assert.equal(new Set(deep.items.map(item => item.id)).size, 5);
  assert.ok(deep.items.every(item => item.category === 'large-file' && item.safety !== 'safe'));
  assert.equal(deep.items.find(item => item.name === '数据库.db').safety, 'keep');
  assert.deepEqual(files(deep), files(await scan({ mode: 'large', folder, minMB: 0 })));
  assert.deepEqual(files(deep), files(await scan({ ...opts, deep: true, compatible: true })));
  assert.equal((await scan({ ...opts, refresh: true })).reused, 0);
  await assert.rejects(scan({ ...opts, folder: path.join(folder, '目录链接') }), /无法读取/);
});

test('目录扫描取消时仅返回已读目录和已统计大小，后续刷新不复用残缺记录', async t => {
  const folder = await sample(t);
  const opts = { mode: 'space', folder };
  const stop = new AbortController();
  const partial = await scan(opts, progress => {
    assert.equal(progress.matches, 2);
    assert.equal(progress.totalSize, 15);
    stop.abort();
  }, stop.signal);
  assert.ok(partial.cancelled);
  assert.equal(partial.folders.length, 1);
  assert.equal(partial.folders[0].size, partial.totalSize);
  const next = await scan({ ...opts, refresh: true });
  assert.equal(next.reused, 0);
  assert.equal(next.matches, 5);
});

test('根目录和首次读到的子目录立即可见，各帧祖先大小与已读文件相符', async t => {
  const folder = await sample(t);
  for (const options of [{}, { refresh: true }, { compatible: true }]) {
    const frames = [];
    const result = await scan({ mode: 'space', folder, ...options }, (data, folders) => {
      const root = folders[0];
      assert.equal(root.count, data.visited);
      assert.equal(root.size, data.totalSize);
      assert.equal(root.ownSize, 15);
      frames.push([root.size, folders[1]?.size]);
    });
    assert.deepEqual(frames.slice(0, 2), [[15, undefined], [2095, 2080]]);
    assert.equal(result.folders[0].size, threshold + 2095);
    assert.equal(result.folders[0].largeSize, threshold);
    assert.equal(result.folders[1].count, 3);
  }
});

test('模拟盘根跳过受保护文件与目录，拒绝整盘递归查看明细', { skip: process.platform !== 'win32' }, async t => {
  const root = 'T:\\';
  const read = [];
  t.mock.method(fs, 'realpath', async dir => dir);
  t.mock.method(fs, 'lstat', async dir => ({
    isDirectory: () => dir === root, isFile: () => dir !== root, size: 4096, mtimeMs: 100,
  }));
  t.mock.method(fs, 'readdir', async dir => {
    read.push(dir);
    return ['Program Files', 'pagefile.SYS', 'Boot.ini', '文档.txt'].map((name, i) => ({
      name, isDirectory: () => i === 0, isFile: () => i !== 0,
    }));
  });
  t.mock.method(fs, 'opendir', async dir => fs.readdir(dir));
  const result = await scan({ mode: 'space', drives: [root], compatible: true });
  assert.deepEqual(read, [root]);
  assert.equal(result.totalSize, 4096);
  assert.equal(result.matches, 1);
  const opts = { mode: 'inspect', folder: root, compatible: true };
  assert.deepEqual((await scan(opts)).items.map(file => file.name), ['文档.txt']);
  assert.equal((await scan({ ...opts, offset: 1 })).matches, 0);
  await assert.rejects(scan({ ...opts, deep: true }), /文件夹/);
});

test('五万项上限仅对显式分页的本层明细开放下一批，不读取上一批的文件属性', async t => {
  assert.equal(INSPECT_LIMIT, 50000);
  const folder = path.resolve(__dirname);
  const entry = { name: '示例.txt', isDirectory: () => false, isFile: () => true };
  t.mock.method(fs, 'opendir', async () => [
    { name: '子目录', isDirectory: () => true, isFile: () => false },
    ...Array(INSPECT_LIMIT).fill(entry), { ...entry, name: '下一批.txt' },
  ]);
  const stats = t.mock.method(fs, 'lstat', async () => ({
    isDirectory: () => true, isFile: () => true, size: 1, mtimeMs: 100,
  }));
  const opts = { mode: 'inspect', folder, compatible: true };
  await assert.rejects(scan(opts), /缩小/);
  await assert.rejects(scan({ ...opts, deep: true, offset: 0 }), /缩小/);
  const first = await scan({ ...opts, offset: 0 });
  assert.equal(first.matches, INSPECT_LIMIT);
  assert.equal(first.hasMore, true);
  const before = stats.mock.callCount();
  const last = await scan({ ...opts, offset: INSPECT_LIMIT });
  assert.equal(stats.mock.callCount() - before, 2);
  assert.deepEqual(last.items.map(item => item.name), ['下一批.txt']);
  assert.equal(last.hasMore, false);
});

test('原生明细单目录和并行目录共享上限，达到上限仍返回完整清单', async t => {
  let binding;
  try { binding = require('../native/build/Release/directory.node'); }
  catch { return t.skip('未编译原生模块'); }
  if (!binding.summarize) return t.skip('旧版原生模块');
  const folder = await sample(t);
  const root = path.join(folder, path.sep);
  const sub = path.join(root, '第1层', path.sep);
  const read = require('node:util').promisify(binding.read);
  assert.equal(await read([root], 0, 1), null);
  assert.equal(await read([root, sub], 0, 3), null);
  const rows = await read([root, sub], 0, 4);
  assert.deepEqual(rows.map(row => row.files.length / 3), [2, 2]);
  if (process.env.REQUIRE_NATIVE) assert.ok(binding.readPage);
  if (!binding.readPage) return;
  const page = require('node:util').promisify(binding.readPage);
  const [first] = await page([root], 0, 1);
  const [last] = await page([root], 1, 1);
  assert.deepEqual(first.dirs, []);
  assert.equal(first.hasMore, true);
  assert.equal(last.hasMore, false);
  assert.deepEqual([...first.files, ...last.files], rows[0].files);
  const tail = await scan({ mode: 'inspect', folder, offset: 1 });
  assert.equal(tail.engine, 'native');
  assert.equal(tail.hasMore, false);
  assert.deepEqual(tail.items.map(item => item.name), [last.files[0]]);
});
