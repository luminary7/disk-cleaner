const ruleEngine = require('../electron/rule-engine');

const os = require('os');
const path = require('path');
const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;
const old = Date.now() - 10 * DAY;
const recent = Date.now() - 2 * HOUR;

const samples = [
  {
    name: 'protected system dll',
    path: 'C:\\Windows\\System32\\kernel32.dll',
    category: 'system',
    size: 1024 * 1024,
    mtimeMs: old,
    expected: 'keep',
  },
  {
    name: 'old temp file',
    path: path.join(os.tmpdir(), 'old.tmp'),
    category: 'temp',
    size: 1024 * 1024,
    mtimeMs: old,
    expected: 'safe',
  },
  {
    name: 'recent temp file',
    path: 'C:\\Users\\u\\AppData\\Local\\Temp\\recent.tmp',
    category: 'temp',
    size: 1024 * 1024,
    mtimeMs: recent,
    expected: 'caution',
  },
  {
    name: 'unknown temp extension needs confirmation',
    path: 'C:\\Users\\u\\AppData\\Local\\Temp\\session.lock',
    category: 'temp',
    size: 1024 * 1024,
    mtimeMs: old,
    expected: 'caution',
  },
  {
    name: 'wechat user document',
    path: 'C:\\Users\\u\\Documents\\WeChat Files\\user\\FileStorage\\File\\2026-06\\contract.pdf',
    category: 'app',
    size: 1024 * 1024,
    mtimeMs: old,
    expected: 'caution',
  },
  {
    name: 'qq user image',
    path: 'C:\\Users\\u\\Documents\\Tencent Files\\123\\Image\\photo.jpg',
    category: 'app',
    size: 1024 * 1024,
    mtimeMs: old,
    expected: 'caution',
  },
  {
    name: 'known app cache',
    path: path.join(os.homedir(), 'AppData/Roaming/Tencent/WeChat/Cache/old.log'),
    category: 'app',
    size: 1024 * 1024,
    mtimeMs: old,
    expected: 'safe',
  },
  {
    name: 'archive in downloads',
    path: 'C:\\Users\\u\\Downloads\\installer.zip',
    category: 'large-file',
    size: 200 * 1024 * 1024,
    mtimeMs: old,
    expected: 'caution',
  },
  {
    name: 'game resource',
    path: 'D:\\Games\\Steam\\steamapps\\common\\Game\\big.pak',
    category: 'large-file',
    size: 2 * 1024 * 1024 * 1024,
    mtimeMs: old,
    expected: 'keep',
  },
  {
    name: 'unknown file in game folder',
    path: 'D:\\Games\\Steam\\steamapps\\common\\Game\\asset.bundle',
    category: 'large-file',
    size: 500 * 1024 * 1024,
    mtimeMs: old,
    expected: 'keep',
  },
  {
    name: 'comfyui model checkpoint',
    path: 'C:\\software\\comfyUI\\models\\checkpoints\\model.safetensors',
    category: 'large-file',
    size: 4 * 1024 * 1024 * 1024,
    mtimeMs: old,
    expected: 'caution',
  },
  {
    name: 'unknown large file',
    path: 'D:\\Downloads\\dataset.partfile',
    category: 'large-file',
    size: 200 * 1024 * 1024,
    mtimeMs: old,
    expected: 'caution',
  },
  {
    name: 'structural database',
    path: 'C:\\Users\\u\\AppData\\Roaming\\ImportantApp\\profile.sqlite',
    category: 'large-file',
    size: 200 * 1024 * 1024,
    mtimeMs: old,
    expected: 'keep',
  },
  {
    name: 'secret key file',
    path: 'D:\\Backup\\server.pem',
    category: 'large-file',
    size: 100 * 1024 * 1024,
    mtimeMs: old,
    expected: 'keep',
  },
  {
    name: 'video file',
    path: 'D:\\Movies\\movie.mkv',
    category: 'large-file',
    size: 2 * 1024 * 1024 * 1024,
    mtimeMs: old,
    expected: 'caution',
  },
  {
    name: 'virtual disk',
    path: 'D:\\VMs\\ubuntu.vhdx',
    category: 'large-file',
    size: 10 * 1024 * 1024 * 1024,
    mtimeMs: old,
    expected: 'keep',
  },
  {
    name: 'no extension',
    path: 'D:\\Downloads\\largefile',
    category: 'large-file',
    size: 100 * 1024 * 1024,
    mtimeMs: old,
    expected: 'caution',
  },
];

for (const file of [
  'C:\\Users\\u\\.ssh\\id_ed25519', 'D:\\备份\\.gnupg\\private-keys-v1.d\\secret',
  'C:\\Users\\u\\NTUSER.DAT', 'C:\\Users\\u\\AppData\\Local\\Microsoft\\Windows\\UsrClass.dat',
  'C:\\Users\\u\\AppData\\Local\\Google\\Chrome\\User Data\\Default\\Login Data',
  'C:\\Windows\\explorer.exe', 'D:\\工作目录\\.git\\HEAD',
]) {
  samples.push({ name: file, path: file, category: 'large-file', size: 1024, mtimeMs: old, expected: 'keep' });
}
for (const [file, expected] of [
  ['a.key', 'keep'], ['a.pem', 'keep'], ['a.db', 'keep'], ['a.docx', 'caution'],
  ['a.zip', 'caution'], ['a.gguf', 'caution'], ['a.jpg', 'caution'], ['a.bak', 'caution'],
]) {
  samples.push({ name: file, path: path.join(os.tmpdir(), file), category: 'temp', size: 4096, mtimeMs: old, expected });
}
for (const [file, category, mtimeMs, expected] of [
  ['D:\\Temp\\old.tmp', 'temp', old, 'caution'],
  ['D:\\Cache\\old.log', 'app', old, 'caution'],
  ['D:\\Logs\\a.db', 'app', old, 'keep'],
  ['C:\\Users\\u\\Documents\\Cache\\old.log', 'app', old, 'caution'],
  [path.join(os.tmpdir(), 'missing.tmp'), 'temp', undefined, 'caution'],
  [path.join(os.tmpdir(), 'invalid.tmp'), 'temp', -1, 'caution'],
  [path.join(os.homedir(), 'AppData/Roaming/Tencent/QQ/Logs/a.log'), 'app', Date.now() - 4 * DAY, 'caution'],
  [path.join(os.homedir(), 'AppData/Local/Microsoft/Windows/INetCache/a.cache'), 'browser', old, 'safe'],
]) {
  samples.push({ name: file, path: file, category, size: 4096, mtimeMs, expected });
}

for (const [name, expected] of [
  ['games\\world.tmp', 'keep'],
  ['node_modules\\core.log', 'keep'],
  ['cache_data\\render.tmp', 'safe'],
]) {
  samples.push({ name, path: path.join(os.tmpdir(), name), category: 'temp', size: 70 * 1024 * 1024, mtimeMs: old, expected });
}

let failures = 0;

for (const sample of samples) {
  const actual = ruleEngine.evaluate(sample.path, sample.size, sample.category, { mtimeMs: sample.mtimeMs });
  if (actual !== sample.expected) {
    failures++;
    console.error(`[FAIL] ${sample.name}: expected ${sample.expected}, got ${actual}`);
    console.error(`       ${sample.path}`);
  } else {
    console.log(`[PASS] ${sample.name}: ${actual}`);
  }
}

if (failures > 0) {
  console.error(`Rule verification failed: ${failures} sample(s) did not match policy.`);
  process.exit(1);
}

console.log(`Rule verification passed: ${samples.length} samples.`);

// 独立验证进程中模拟文件状态、回收站和日志，不操作真实文件。
async function verifyCleanup() {
  const assert = require('node:assert/strict');
  const trashed = [];
  const logs = [];
  require.cache[require.resolve('electron')] = {
    loaded: true,
    exports: { shell: { trashItem: async file => trashed.push(file) } },
  };
  const logger = require('../electron/logger');
  logger.writeLog = (_, file) => logs.push(file);
  const { moveToTrash, moveBatchToTrash } = require('../electron/file-operator');
  const item = { path: path.join(os.tmpdir(), 'old.tmp'), category: 'temp', safety: 'safe', size: 4096, mtimeMs: old };
  const stat = { size: item.size, mtimeMs: old, isFile: () => true };
  require('fs').promises.realpath = async file => file;
  require('fs').promises.lstat = async () => stat;

  const overrides = { skipValidation: true, forceKeep: true, allowCaution: true };
  const blocked = await moveBatchToTrash([
    { ...item, size: 2048 }, { ...item, mtimeMs: old - DAY },
    { ...item, safety: 'keep' }, { ...item, path: item.path + '.pem' },
  ], overrides);
  assert.ok(blocked.every(result => !result.success));
  stat.mtimeMs = recent;
  assert.equal((await moveToTrash({ ...item, mtimeMs: recent }, { skipValidation: true })).success, false);
  stat.isFile = () => false;
  assert.equal((await moveToTrash({ ...item, mtimeMs: recent }, overrides)).success, false);
  assert.deepEqual(trashed, []);
  stat.isFile = () => true;
  assert.equal((await moveToTrash({ ...item, mtimeMs: recent, safety: 'caution' }, { allowCaution: true })).success, true);
  stat.mtimeMs = old;
  assert.equal((await moveBatchToTrash([item]))[0].success, true);
  assert.deepEqual(trashed, [item.path, item.path]);
  assert.deepEqual(logs, trashed);
  console.log('Cleanup verification passed.');
}

verifyCleanup().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
