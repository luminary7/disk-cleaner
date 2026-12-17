const { shell } = require('electron');
const fs = require('node:fs/promises');
const path = require('node:path');
const { execFile } = require('node:child_process');
const { setTimeout: delay } = require('node:timers/promises');
const rules = require('./rule-engine');
const logger = require('./logger');

async function getDetails(item) {
  const [level, reason] = rules.policy(item.path, item.size, item.category, item);
  const stat = await fs.lstat(item.path).catch(() => null);
  const changed = !stat?.isFile() || stat.size !== item.size || stat.mtimeMs !== item.mtimeMs || level !== item.safety;
  return { reason, changed, created: stat?.birthtimeMs, accessed: stat?.atimeMs };
}

// 文件路径一律来自主进程最近一次扫描，清理前仍须核对当前文件。
async function moveToTrash(item, options = {}) {
  const file = item.path;
  if (!file || !path.isAbsolute(file) || path.parse(file).root === file || rules.isExcludedPath(file)) {
    return { success: false, error: '路径受保护' };
  }
  try {
    const resolved = await fs.realpath(file);
    if (resolved.toLowerCase() !== file.toLowerCase() || rules.isExcludedPath(resolved)) {
      return { success: false, error: '路径指向其他位置，请重新扫描' };
    }
    const stat = await fs.lstat(file);
    if (!stat.isFile()) return { success: false, error: '仅支持普通文件' };
    if (item.size !== stat.size || item.mtimeMs !== stat.mtimeMs) {
      return { success: false, error: '文件已变化，请重新扫描' };
    }
    const safety = rules.evaluate(file, stat.size, item.category, stat);
    if (safety === 'keep' || item.safety === 'keep' || item.ai?.safety === 'keep') {
      return { success: false, error: '受保护的文件' };
    }
    if (safety === 'caution' && item.safety === 'safe' && item.ai?.safety !== 'caution') {
      return { success: false, error: '风险评级发生变化，请重新扫描' };
    }
    if ((safety !== 'safe' || item.safety !== 'safe' || item.ai?.safety === 'caution') && options.allowCaution !== true) {
      return { success: false, error: '需要确认后清理' };
    }
    if (options.signal?.aborted) return { success: false, error: '已停止' };
    await shell.trashItem(file);
    logger.writeLog('trash', file, stat.size);
    return { success: true };
  } catch (err) {
    return { success: false, error: err.code === 'ENOENT' ? '文件已不存在' : err.message };
  }
}

// 控制在途任务数，停止后仅等待已经交给系统的操作。
async function moveBatchToTrash(items, options = {}, onProgress) {
  let next = 0, completed = 0, last = -Infinity;
  const results = [];
  async function worker() {
    while (next < items.length && !options.signal?.aborted) {
      const item = items[next++];
      const result = await moveToTrash(item, options);
      results.push({ ...item, ...result });
      ++completed;
      if (performance.now() - last > 80 || completed === items.length) {
        last = performance.now();
        onProgress?.(completed, items.length, item.name);
      }
    }
  }
  await Promise.all(Array.from({ length: Math.min(items.length, 12) }, worker));
  return results;
}

// 脚本为固定字符串，批量数据走标准输入，不向临时目录写入文件路径。
function powershell(script, input = '') {
  return new Promise((resolve, reject) => {
    const child = execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script],
      { windowsHide: true, timeout: 120000, maxBuffer: 8 * 1024 * 1024 },
      (error, output) => error ? reject(error) : resolve(output.trim()));
    child.stdin.on('error', reject);
    child.stdin.end(input, 'utf8');
  });
}

async function createSystemRestorePoint() {
  try {
    await powershell("Checkpoint-Computer -Description 'No Red Disk' -RestorePointType MODIFY_SETTINGS -ErrorAction Stop -WarningAction Stop");
    return { success: true, message: '已创建系统还原点' };
  } catch {
    return { success: false, message: '未能创建还原点，请检查系统保护、权限或创建频率。' };
  }
}

// 不按同名文件猜测。仅尝试恢复本批次中原路径、大小及回收时间均匹配的唯一项。
const restoreScript = `
$ErrorActionPreference = 'Stop'
[Console]::InputEncoding = [Text.Encoding]::UTF8
$job = [Console]::In.ReadToEnd() | ConvertFrom-Json
$since = [DateTimeOffset]::FromUnixTimeMilliseconds($job.start).LocalDateTime.AddSeconds(-1)
$until = [DateTimeOffset]::FromUnixTimeMilliseconds($job.end).LocalDateTime.AddSeconds(1)
$want = @{}
$found = @{}
foreach ($f in $job.items) { $want[$f.path] = $f.size }
$bin = (New-Object -ComObject Shell.Application).NameSpace(10)
foreach ($file in $bin.Items()) {
  $when = $file.ExtendedProperty('System.Recycle.DateDeleted')
  if (!$when -or $when -lt $since -or $when -gt $until) { continue }
  $dir = $file.ExtendedProperty('System.Recycle.DeletedFrom')
  if (!$dir) { continue }
  $key = [IO.Path]::Combine($dir, $file.Name)
  if (!$want.ContainsKey($key) -or $want[$key] -ne $file.ExtendedProperty('System.Size')) { continue }
  if ($found.ContainsKey($key)) { $found[$key] = $null } else { $found[$key] = $file }
}
for ($i = 0; $i -lt $job.items.Count; $i++) {
  $key = $job.items[$i].path
  if ($found[$key] -and !(Test-Path -LiteralPath $key)) {
    try { $found[$key].InvokeVerb('undelete'); Write-Output $i } catch {}
  }
}`;

async function restoreFromTrash(batch) {
  const { items, start, end } = batch;
  try {
    const output = await powershell(restoreScript, JSON.stringify({
      start, end, items: items.map(({ path, size }) => ({ path, size })),
    }));
    const requests = output.split(/\s+/).filter(Boolean).map(i => items[Number(i)]).filter(Boolean);
    let restored = 0;
    for (const wait of [150, 400, 900]) {
      if (restored === requests.length) break;
      await delay(wait);
      for (let i = 0; i < requests.length; ++i) {
        const item = requests[i];
        if (!item) continue;
        const stat = await fs.lstat(item.path).catch(() => null);
        if (stat?.isFile() && stat.size === item.size && stat.mtimeMs === item.mtimeMs) {
          ++restored;
          logger.writeLog('restore', item.path, item.size);
          requests[i] = null;
        }
      }
    }
    return { restored, failed: items.length - restored };
  } catch {
    return { restored: 0, failed: items.length };
  }
}

module.exports = { getDetails, moveToTrash, moveBatchToTrash, createSystemRestorePoint, restoreFromTrash };
