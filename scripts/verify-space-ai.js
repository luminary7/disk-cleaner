// 使用虚构元数据和模拟 AI，验证空间地图只把用户确认的分组交给服务。
const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const provider = require('../electron/ai-provider');
const config = { mode: 'custom', apiKey: 'test', model: 'test', endpoint: 'https://mock.invalid' };
const yes = { id: 0, recommend: true, reason: '可重建的旧缓存，确认应用已退出。' };
const no = { id: 1, recommend: false, reason: '可能仍需使用。' };

test('分组分析只发送摘要，隐藏用户名，按编号匹配并拒绝重复、遗漏及无效建议', async t => {
  const data = [0, 1].map(i => ({
    id: 'internal:' + i, path: 'C:\\Users\\user123\\Cache', kind: '缓存', count: 1, size: 200, newest: 1234,
    items: [{ name: 'private-name.tmp' }],
  }));
  let results = [no, { ...yes, path: 'C:\\自造文件' }];
  t.mock.method(global, 'fetch', async (_, init) => {
    assert.doesNotMatch(init.body, /private-name|user123|internal:/);
    assert.match(init.body, /%USERPROFILE%/);
    return { ok: true, json: async () => ({ choices: [{ message: { content: JSON.stringify({ results }) } }] }) };
  });
  assert.deepEqual(await provider.suggestCleanup(config, data), [
    { recommend: true, reason: yes.reason }, { recommend: false, reason: no.reason },
  ]);
  for (results of [[yes, yes], [yes], [yes, { ...no, recommend: 'false' }], [yes, { ...no, reason: '' }]]) {
    await assert.rejects(provider.suggestCleanup(config, data), /分组/);
  }
});

test('地图建议须通过有效分组编号和文件确认，取消、重新扫描或回收后不复用旧名单', async t => {
  require.cache[require.resolve('electron')] = { loaded: true, exports: { shell: {} } };
  const { createOperations } = require('../electron/operations');
  const scanner = require('../electron/scanner');
  const fileOps = require('../electron/file-operator');
  const folder = path.resolve(__dirname, '../src/assets');
  const options = { mode: 'space', folder };
  const ops = createOperations({ get: (key, fallback) => key === 'settings' ? { createRestorePoint: false } : fallback }, () => {});
  const id = (await ops.scan(options)).level.current.id;
  await assert.rejects(ops.prepareSpaceAI(folder, false), /过期/);
  let sequence = 0;
  t.mock.method(scanner, 'scan', async () => {
    const items = ['old.tmp', 'old.log', 'blocked.db'].map((name, i) => ({
      id: 'sample:' + ++sequence, name, path: path.join(folder, name), size: 100 + i, category: 'large-file',
      safety: i === 2 ? 'keep' : 'caution', mtimeMs: 1000,
    }));
    return { items, visited: 3, skipped: 0, cancelled: false };
  });
  const service = t.mock.method(provider, 'suggestCleanup', async (_, groups) => groups.map((g, i) =>
    ({ recommend: i === 0, reason: i ? '建议保留' : '可以核对' })));
  const prepare = () => ops.prepareSpaceAI(id, true);
  const first = await prepare();
  assert.ok(first.groups.length);
  const preview = await prepare();
  assert.ok(preview.groups.length);
  assert.equal(service.mock.callCount(), 0);
  assert.ok(preview.groups.every(g => !g.items && g.path === folder));
  const ids = preview.groups.map(g => g.id);
  await assert.rejects(ops.analyzeSpace(first.groups.map(g => g.id)), /过期/);
  await assert.rejects(ops.analyzeSpace(['fake']), /过期/);
  await assert.rejects(ops.analyzeSpace([ids[0], ids[0]]), /分组/);
  assert.throws(() => ops.selected(ids), /过期/);
  service.mock.mockImplementationOnce(async () => { ops.cancel('ai'); return []; });
  await assert.rejects(ops.analyzeSpace(ids), /停止/);
  const results = await ops.analyzeSpace(ids);
  assert.ok(results[0].items.length);
  assert.ok(results.slice(1).every(g => !g.items));
  const files = results[0].items.map(f => f.id);
  assert.ok(ops.selected(files).every(f => f.safety === 'caution'));
  await assert.rejects(ops.clean(files, false), /确认/);
  await assert.rejects(ops.analyzeSpace(ids), /过期/);
  t.mock.method(fileOps, 'moveBatchToTrash', async items => items.map(f => ({ ...f, success: true })));
  assert.equal((await ops.clean(files, true)).paths.length, files.length);
  assert.throws(() => ops.selected(files), /过期/);
  await assert.rejects(prepare(), /过期/);
});

test('局部地图抽样不能标为完整，地图重扫后不能提交上次的预览', async t => {
  const { createOperations } = require('../electron/operations');
  const scanner = require('../electron/scanner');
  const ops = createOperations({ get: (_, fallback) => fallback }, () => {});
  const folder = path.resolve(__dirname, '../src/assets');
  const row = { name: folder, parent: -1, count: 1, ownCount: 1, ownSize: 1, size: 1, largeSize: 0 };
  t.mock.method(scanner, 'scan', async ({ mode }) => mode === 'space' ? { mode, cancelled: true, folders: [row] } :
    { mode, visited: 1, skipped: 0, items: [{ name: 'test.log', id: '1:0', mtimeMs: 1, size: 1,
      path: path.join(folder, 'test.log'), safety: 'caution' }] });
  const opts = { mode: 'space', folder };
  const { level } = await ops.scan(opts);
  const preview = await ops.prepareSpaceAI(level.current.id, false);
  assert.equal(preview.partial, true);
  assert.equal(preview.groups.length, 1);
  await ops.scan(opts);
  await assert.rejects(ops.analyzeSpace([preview.groups[0].id]), /过期/);
});
