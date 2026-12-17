// 只读实测，不记录文件名。可传入旧版 electron 目录，交替执行以降低系统文件缓存偏差。
const path = require('node:path');
const { lstatSync } = require('node:fs');
const { performance } = require('node:perf_hooks');
const { scan } = require('../electron/scanner');
const { invalidate } = require('../electron/scan-index');

const previous = process.argv[2] && require(path.resolve(process.argv[2], 'scanner.js'));
const drive = (process.env.SystemDrive || 'C:') + '\\';
const scenarios = [
  ['dependencies', { mode: 'large', drives: [path.resolve('node_modules')] }],
  ['quick', { mode: 'quick', drives: [drive] }],
  ['large', { mode: 'large', drives: [drive] }],
];

async function timed(name, options, version, round) {
  const start = performance.now();
  const result = version === 'v1'
    ? await previous[options.mode === 'quick' ? 'startScan' : 'startLargeFileScan'](() => {}, options.drives)
    : await scan({ ...options, refresh: version === 'refresh' });
  const ms = performance.now() - start;
  const items = result.items || result;
  console.log(JSON.stringify({ name, round, version, ms: +ms.toFixed(2), engine: result.engine,
    visited: result.visited, reused: result.reused, hits: items.length,
    bytes: items.reduce((n, i) => n + i.size, 0), safe: items.filter(i => i.safety === 'safe').length }));
  return items;
}

async function main() {
  for (const [name, options] of scenarios) {
    if (process.argv[3] && process.argv[3] !== name) continue;
    for (let round = 1; round <= 3; round++) {
      let old;
      if (previous && round % 2) old = await timed(name, options, 'v1', round);
      const fresh = await timed(name, options, 'v2', round);
      const refreshed = await timed(name, options, 'refresh', round);
      invalidate();
      if (previous && round % 2 === 0) old = await timed(name, options, 'v1', round);
      const index = new Map(fresh.map(i => [i.path, i]));
      const missing = old?.filter(i => !index.has(i.path)) || [];
      const nowGone = missing.filter(item => {
        try { return lstatSync(item.path).size !== item.size; } catch { return true; }
      });
      const changed = old?.filter(i => index.has(i.path) && index.get(i.path).size !== i.size);
      console.log(JSON.stringify({ name, round, matchesWithOld: old && old.length - missing.length,
        matchesWithRefresh: refreshed.filter(i => index.has(i.path)).length,
        oldOnly: missing.length, oldOnlyNowGoneOrChanged: nowGone.length, differentSizes: changed?.length }));
    }
  }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
