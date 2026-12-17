// 只读校验 Windows 安装包、更新清单和随包发布的原生模块。
const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');
const assert = require('node:assert/strict');
const { build, version } = require('../package.json');

const root = path.resolve(__dirname, '..');
const out = path.join(root, build.directories.output);
const resources = path.join(out, 'win-unpacked', 'resources');
const name = build.nsis.artifactName.replace('${version}', version).replace('${ext}', 'exe');
const setup = path.join(out, name);
const sha512 = createHash('sha512').update(fs.readFileSync(setup)).digest('base64');
const manifest = fs.readFileSync(path.join(out, 'latest.yml'), 'utf8').split(/\r?\n/).map(line => line.trim());
for (const field of ['version: ' + version, '- url: ' + name, 'path: ' + name, 'size: ' + fs.statSync(setup).size]) {
  assert.ok(manifest.includes(field), '更新清单不匹配 ' + field);
}
assert.equal(manifest.filter(line => line === 'sha512: ' + sha512).length, 2, '安装包校验和不匹配');
assert.ok(fs.statSync(setup + '.blockmap').size > 0, '缺少差分更新文件');
const feed = fs.readFileSync(path.join(resources, 'app-update.yml'), 'utf8').split(/\r?\n/);
for (const field of ['owner', 'repo', 'provider']) {
  assert.ok(feed.includes(field + ': ' + build.publish[0][field]), '更新源不匹配 ' + field);
}
assert.deepEqual(fs.readFileSync(path.join(resources, 'directory.node')),
  fs.readFileSync(path.join(root, 'native/build/Release/directory.node')), '原生扫描器不是本次构建的版本');
console.log(name + ' · GitHub 更新源、清单、SHA-512、差分文件和原生模块校验通过');
