// 在隐藏的 Electron 窗口内检查生产页面与真实 preload。所有 IPC 均指向本地样本。
const { app, BrowserWindow, ipcMain } = require('electron');
const path = require('node:path');
const assert = require('node:assert/strict');
const root = path.resolve(__dirname, '..');
app.disableHardwareAcceleration();
app.setPath('userData', path.join(root, '.cache', 'ui-test'));

async function exercise() {
  const find = selector => document.querySelector(selector);
  const rightClick = selector => find(selector).dispatchEvent(new MouseEvent('contextmenu',
    { bubbles: true, cancelable: true, clientX: innerWidth - 8, clientY: innerHeight - 8, button: 2 }));
  async function wait(test, message) {
    const until = performance.now() + 5000;
    while (!test()) {
      if (performance.now() > until) throw new Error(message);
      await new Promise(resolve => setTimeout(resolve, 16));
    }
  }
  await wait(() => find('.hero .primary:enabled'), '没有可用磁盘');
  const root = document.documentElement;
  if (root.dataset.theme !== 'classic') throw new Error('未主动选择时应使用原版默认主题');
  const logo = find('.brand button');
  if (!logo) throw new Error('彩蛋没有移到侧边栏图标');
  localStorage.catSound = 'on';
  const sound = find('.mascot audio');
  await wait(() => sound?.readyState >= 2, '玩具鸭声音未加载');
  find('.mascot').click();
  const motion = !matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (motion !== !!find('.mascot .jelly').getAnimations().length) throw new Error('回弹与系统动效偏好不符');
  if (find('.mascot .ssd').getAnimations().length) throw new Error('底座不应一起变形');
  await wait(() => sound.currentTime > 0, '捏猫未播放声音');
  if (find('dialog[open]')) throw new Error('捏猫不应弹出彩蛋');
  find('.nav-settings').click();
  for (const id of ['mint', 'moon', 'strawberry', 'classic']) {
    await wait(() => find('.theme-choice[data-theme="' + id + '"]'), '主题预览未加载');
    find('.theme-choice[data-theme="' + id + '"]').click();
    await wait(() => root.dataset.theme === id && localStorage.themeChoice === id, '应用主题失败');
    const crescents = Array.from(document.querySelectorAll('.theme-choice .moon')).filter(el => el.offsetWidth);
    if (crescents.length !== 1 || !crescents[0].closest('[data-theme="moon"].theme-choice')) {
      throw new Error('主题预览的装饰层相互干扰');
    }
  }
  for (const mode of ['dark', 'light', 'system']) {
    find('[data-mode="' + mode + '"]').click();
    await wait(() => localStorage.classicMode === mode, '默认主题外观未保存');
    if (root.dataset.theme !== 'classic') throw new Error('调整明暗不应启用猫猫主题');
  }
  find('[aria-label="捏猫音效"]').click();
  await wait(() => localStorage.catSound === 'off', '静音设置未保存');
  logo.click();
  await wait(() => find('dialog[open] .egg'), '侧边栏没有打开旧版彩蛋');
  find('dialog header button').click();
  find('.nav-ai').click();
  await wait(() => find('.suggestions button'), '未加载聊天示例');
  find('.suggestions button:last-child').click();
  const send = find('[aria-label="向 AI 提问"]').parentElement.querySelector('button');
  await wait(() => !send.disabled, '未填入示例问题');
  send.click();
  await wait(() => find('.chat.assistant'), '未收到模拟回复');
  const reply = find('.chat.assistant');
  if (reply.querySelector('ol strong')?.textContent !== '确认它是什么缓存' ||
      !reply.querySelector('li code') || !reply.querySelector('blockquote') ||
      !reply.querySelector('pre code') || !reply.querySelector('table td') || !reply.querySelector('h3')) {
    throw new Error('AI 回复未正确渲染 Markdown');
  }
  if (reply.querySelector('img, script, iframe, [onerror]') || reply.querySelectorAll('a').length !== 1 ||
      reply.querySelector('a').href !== 'https://example.org/') throw new Error('AI 回复中存在不安全的内容');
  find('.nav-home').click();
  await wait(() => find('.hero .primary:enabled'), '未返回首页');
  find('.mascot').click();
  if (!find('.mascot audio').paused) throw new Error('静音后仍有声音');
  if (motion && !find('.mascot .jelly').getAnimations().length) throw new Error('静音后应保留回弹');
  localStorage.removeItem('catSound');
  find('.hero .primary').click();
  await wait(() => find('.entry input:checked'), '未自动选中可清理项');
  const rows = find('.rows');
  if (document.querySelectorAll('.entry').length > 40) throw new Error('列表未按可视区域渲染');
  rows.scrollTop = 12000;
  await wait(() => +find('.entry').getAttribute('aria-posinset') > 100, '没有切换到滚动后的文件');
  find('.nav-settings').click();
  await wait(() => find('.page-settings'), '未打开偏好设置');
  find('.nav-quick').click();
  await wait(() => rows.clientHeight && !find('.page-settings'), '未回到文件列表');
  if (rows.scrollTop !== 12000) throw new Error('切换页面丢失滚动位置');
  find('.filters button').click();
  await wait(() => !find('.table-footer .primary:enabled'), '切换筛选应清空勾选');
  find('.table-head input').click();
  await wait(() => find('.table-footer .primary:enabled'), '全选失败');
  find('.table-footer .primary').click();
  await wait(() => find('dialog[open] .danger:disabled'), '混选缺少确认');
  find('dialog input').click();
  await wait(() => find('dialog .danger:enabled'), '确认混选失败');
  find('.preview .skip').click();
  await wait(() => !find('dialog input') && find('dialog .danger:enabled'), '跳过谨慎项后未更新预览');
  find('.review-options button').click();
  await wait(() => find('dialog .danger:disabled'), '加回谨慎项后未重置确认');
  find('.review-options button').click();
  await wait(() => !find('.preview .caution') && find('dialog .danger:enabled'), '仅保留可清理项失败');
  find('dialog footer .secondary').click();
  await wait(() => !find('dialog[open]'), '取消预览失败');
  const source = find('.page-quick select');
  source.value = '微信缓存';
  source.dispatchEvent(new Event('change', { bubbles: true }));
  await wait(() => find('.entry .source')?.textContent.includes('微信缓存'), '来源筛选失败');
  if (find('.entry input:checked') || !find('.entry input:disabled')) throw new Error('安全等级或选择状态异常');
  find('.entry input:enabled').click();
  await wait(() => find('.table-footer .primary:enabled'), '未能勾选谨慎项');
  find('.table-footer .primary').click();
  await wait(() => find('dialog[open] .danger:disabled'), '缺少二次确认');
  find('dialog input').click();
  await wait(() => find('dialog .danger:enabled'), '确认后按钮未启用');
  find('dialog .danger').click();
  await wait(() => find('dialog h2')?.textContent === '清理完成', '模拟回收未完成');
  find('dialog footer .primary').click();
  find('.nav-space').click();
  await wait(() => find('.page-space .launch .primary:enabled'), '没有空间地图入口');
  find('.page-space .launch .primary').click();
  await wait(() => find('.space-stop') && find('.space-tile') && find('.space-stats').innerText.includes('120 GB'),
    '扫描仍在进行时没有显示目录占用');
  if (find('dialog[open]') || find('.space-inspect:enabled')) throw new Error('扫描中不应遮挡地图或允许打开清理明细');
  rightClick('.space-tile');
  await wait(() => find('.space-menu .space-open:enabled') && find('.space-analyze:disabled'), '扫描中菜单状态错误');
  const menu = find('.space-menu').getBoundingClientRect();
  if (menu.right > innerWidth || menu.bottom > innerHeight) throw new Error('目录菜单越界');
  find('.space-menu .space-open').click();
  await wait(() => !find('.space-menu'), '打开目录后菜单未关闭');
  find('.space-tile').click();
  await wait(() => find('.space-up:enabled') && find('.space-stats').innerText.includes('160 GB'),
    '扫描中切换目录未收到该层的更新');
  if (find('.space-row').textContent.includes('Users') || find('.space-inspect:enabled')) throw new Error('更新后层级或操作状态异常');
  find('.nav-home').click();
  await wait(() => find('.home .drive:nth-child(2)'), '无法在扫描时切回首页');
  find('.home .drive:nth-child(2)').click();
  await wait(() => find('.home .drive:nth-child(2)[aria-pressed=true]'), '切换磁盘选择失败');
  find('.nav-space').click();
  await wait(() => !find('.home') && find('.space-stop') && find('.space-up:enabled'), '切换页面丢失扫描中正在浏览的位置');
  find('.space-stop').click();
  await wait(() => !find('.space-stop') && find('.space-map .warning') && find('.space-up:enabled') && find('.space-inspect:enabled'),
    '停止后应保留当前层、显示部分结果并开放明细');
  find('.nav-home').click();
  await wait(() => find('.home .drive:nth-child(2)[aria-pressed=true]'), '结束扫描时覆盖了首页新的磁盘选择');
  find('.nav-space').click();
  await wait(() => !find('.home'), '未回到部分结果');
  find('.space-up').click();
  await wait(() => find('.space-up:disabled'), '停止后无法返回根目录');
  find('.space-map .page-header .primary').click();
  await wait(() => !find('.space-stop') && find('.space-stats')?.innerText.includes('800 GB'), '未切换到完整结果');
  const stats = find('.space-stats').innerText;
  if (!stats.includes('900 GB') || !stats.includes('300 GB') || !stats.includes('500 GB') || !stats.includes('100 GB')) {
    throw new Error('未分开显示磁盘已用、大文件、小文件和差额');
  }
  rightClick('.space-row');
  await wait(() => find('.space-analyze:enabled'), '目录缺少 AI 分析菜单');
  find('.space-analyze').click();
  await wait(() => find('.review-submit:enabled'), '未展示发送前的分组预览');
  if (find('.review-clean') || !find('.review-scope').textContent.includes('Users')) throw new Error('分析范围或流程异常');
  find('.review-exclude').click();
  await wait(() => find('.review-submit').textContent.includes('2 组'), '没有跳过取消发送的分组');
  find('.review-submit').click();
  await wait(() => find('.review-clean:disabled'), 'AI 分析后应等用户手动选择');
  if (find('.cleanup-review input:checked') || find('.review-retain input') || !find('.review-retain')) {
    throw new Error('AI 不应默认选中或允许勾选建议保留的组');
  }
  find('.review-expand').click();
  await wait(() => find('.review-file input'), '不能展开复核单个文件');
  find('.review-file input').click();
  await wait(() => find('.review-clean:enabled'), '不能选择单个文件');
  find('.review-clean').click();
  await wait(() => find('dialog .danger:disabled'), 'AI 清单缺少本地二次确认');
  if (document.querySelectorAll('.preview > .row').length !== 1) throw new Error('提交了未选择的文件');
  find('dialog footer .secondary').click();
  await wait(() => !find('dialog[open]'), '取消清理失败');
  find('.review-back').click();
  await wait(() => find('.space-ai'), '未返回地图');
  find('.space-tile').click();
  await wait(() => find('.space-up:enabled'), '无法进入子目录');
  find('.space-up').click();
  await wait(() => find('.space-up:disabled'), '无法返回上一级');
  find('.space-row').click();
  await wait(() => find('.space-up:enabled'), '排行无法定位目录');
  if (!find('.space-row small')?.textContent.includes('182 GB')) throw new Error('未显示子目录的小文件累计大小');
  const initialMap = find('.space-map');
  find('.space-map .page-header .primary').click();
  await wait(() => find('.space-map') !== initialMap && !find('.space-stop') && find('.space-up:enabled'), '刷新后没有保留当前层级');
  find('.space-inspect').click();
  await wait(() => find('.page-space .entry input:enabled'), '未展开小文件清单');
  if (find('.page-space .entry input:checked') || !find('.page-space .entry input:disabled')) throw new Error('小文件勾选或保护异常');
  find('.page-space .table-head input').click();
  await wait(() => find('.page-space .table-footer .primary:enabled'), '文件夹清单未允许勾选');
  find('.page-space .table-footer .primary').click();
  await wait(() => find('dialog .danger:disabled'), '文件夹清单缺少谨慎项确认');
  find('dialog input').click();
  await wait(() => find('dialog .danger:enabled'), '文件夹清单确认失败');
  find('dialog .danger').click();
  await wait(() => find('dialog h2')?.textContent === '清理完成', '小文件模拟回收未完成');
  find('dialog footer .primary').click();
  find('.page-space .space-back').click();
  await wait(() => find('.space-stale'), '清理后仍展示旧占用');
  find('.space-stale .primary').click();
  await wait(() => find('.space-tile'), '未能刷新地图');
  if (document.querySelectorAll('.space-tile').length < 2) throw new Error('占比接近的目录不应全部合并');
  find('.space-row').click();
  await wait(() => find('.space-inspect'), '超大文件夹缺少本层文件入口');
  find('.space-inspect').click();
  await wait(() => find('.page-space .batch-next:enabled'), '文件超过 5 万项时不能换批');
  find('.page-space .entry input:enabled').click();
  find('.page-space .batch-next').click();
  await wait(() => find('.page-space .batch-prev:enabled'), '没有返回上一批的入口');
  if (find('.page-space .entry input:checked')) throw new Error('切换批次时应清空原有勾选');
  find('.page-space .space-back').click();
  await wait(() => find('.space-folder'), '没有打开当前目录的入口');
  rightClick('.space-tile');
  await wait(() => find('.space-open'), '本层文件缺少菜单');
  find('.space-open').click();
  await wait(() => !find('.space-menu'), '没有收起菜单');
  find('.space-ai').click();
  await wait(() => find('.review-submit'), '当前目录缺少分析入口');
  find('.review-exclude').click();
  await wait(() => find('.review-submit').textContent.includes('2 组'), '未更新待分析组');
  find('.review-submit').click();
  await wait(() => find('.review-expand'), '没有分析结果');
  find('.review-expand').click();
  await wait(() => find('.review-file input'), '没有文件级建议');
  find('.review-file input').click();
  await wait(() => find('.review-clean:enabled'), '无法勾选建议');
  find('.review-clean').click();
  await wait(() => find('dialog .danger:disabled'), '谨慎项没有要求确认');
  find('dialog input').click();
  await wait(() => find('dialog .danger:enabled'), '谨慎项无法确认');
  find('dialog .danger').click();
  await wait(() => find('dialog h2')?.textContent === '清理完成', '未完成模拟回收');
  find('dialog footer .primary').click();
  await wait(() => find('.review-clean:disabled') && document.querySelectorAll('.review-file').length === 1,
    '部分回收后没有保留剩余文件或清空勾选');
}

app.whenReady().then(async () => {
  // 使用开发用 Electron 自带的归档，核对兼容枚举没有将其视为虚拟目录。
  const { scan } = require('../electron/scanner');
  const bundle = path.join(root, 'node_modules/electron/dist/resources');
  const archive = require('original-fs').statSync(path.join(bundle, 'default_app.asar'));
  const compatible = await scan({ mode: 'space', folder: bundle, compatible: true });
  assert.ok(compatible.totalSize >= archive.size);
  assert.equal(compatible.totalSize, (await scan({ mode: 'space', folder: bundle })).totalSize);
  const gb = 1024 ** 3;
  const drive = { letter: 'C', path: 'C:\\', system: true, free: 100 * gb, total: 1000 * gb };
  const items = Array.from({ length: 10000 }, (_, i) => ({
    id: String(i), path: 'C:\\样本\\' + i + '.tmp', name: i + '.tmp', size: i + 1024, mtimeMs: 1000,
    category: 'app', description: i < 2 ? '微信缓存' : 'QQ 缓存', safety: i === 0 ? 'caution' : i === 1 ? 'keep' : 'safe',
  }));
  const calls = [];
  const opened = [], sent = [];
  const responses = {
    'drives:detect': [drive, { ...drive, letter: 'D', path: 'D:\\', system: false }], 'app:info': {}, 'app:title-theme': null, 'settings:get': {},
    'ai:get': { config: { mode: 'preset', model: '本地测试' }, presets: [] }, 'update:get': { status: 'idle' },
    'ai:chat': [
      '### 判断缓存能不能清', '1. **确认它是什么缓存**：查看 `C:\\Cache`。', '2. **看位置和占用**。',
      '', '> 请先确认用途。', '', '```text', 'C:\\Cache', '```', '',
      '| 类型 | 建议 |', '| --- | --- |', '| 存档 | 保留 |', '',
      '[参考](https://example.org/) [不安全](javascript:alert) [本地](file:///C:/test)',
      '![图片](https://example.org/test.png) <img src=x onerror=alert(1)>',
    ].join('\n'),
  };
  for (const [name, data] of Object.entries(responses)) ipcMain.handle(name, () => data);
  const node = (name, size, large, count) => ({ name, id: name, size: size * gb, largeSize: large * gb, count, ownCount: count, ownSize: size * gb });
  const disk = { ...node('C:\\', 800, 300, 20850), ownCount: 0, ownSize: 0 };
  const users = { ...node('Users', 415, 145, 12000), ownCount: 2000, ownSize: 45 * gb };
  const level = { current: disk, ancestors: [], children: [users, node('视频素材', 146, 90, 2450), node('ProgramData', 94, 21, 2100),
    node('项目归档', 68, 30, 1900), node('Windows', 37, 9, 1100), node('下载', 25, 5, 800), node('临时文件', 15, 0, 500)] };
  const files = items.slice(0, 2).map((item, i) => ({ ...item, id: 'inspect-' + i, category: 'large-file',
    name: i ? 'vault.db' : '旧照片.jpg', path: 'C:\\Users\\' + (i ? 'vault.db' : '旧照片.jpg') }));
  const groups = ['安装包', '旧缓存', '压缩包'].map((kind, i) => ({
    id: 'group-' + i, kind, path: 'C:\\Users\\样本\\' + ['Downloads', 'Editor\\Cache', 'Archive'][i],
    size: (i + 1) * gb, count: 2, newest: 1735603200000,
  }));
  ipcMain.handle('space:open', (_, id) => { opened.push(id); });
  ipcMain.handle('space:prepare-ai', (_, id, ownOnly) => {
    assert.equal(id, sent.length ? flat.id : users.id);
    assert.equal(ownOnly, false);
    return { groups, folder: 'C:\\Users', ownOnly, visited: 6000, partial: true, skipped: 0, cancelled: false };
  });
  ipcMain.handle('space:analyze', (_, ids) => {
    sent.push(ids);
    return JSON.stringify([{ ...groups[1], recommend: true, reason: '可再生成的旧缓存，建议退出编辑器后核对。',
      items: ['preview-01.cache', 'preview-02.cache'].map((name, i) => ({ ...files[0], id: 'advice-' + i, name,
        path: groups[1].path + '\\' + name, size: gb, mtimeMs: groups[1].newest - i * 86400000 })) },
    { ...groups[2], recommend: false, reason: '压缩包可能是项目备份，建议保留。' }]);
  });
  const flat = node('批次测试', 16, 0, 50001);
  const many = { current: { ...disk, count: 50050, largeSize: 784 * gb }, ancestors: [], children: [
    flat, ...Array.from({ length: 49 }, (_, i) => node('目录' + i, 16, 16, 1)),
  ] };
  const partialRoot = { ...disk, size: 120 * gb, largeSize: 30 * gb, count: 3200 };
  const partial = { current: { ...users, size: 160 * gb, largeSize: 45 * gb, count: 4200 },
    ancestors: [{ ...partialRoot, size: 180 * gb, largeSize: 45 * gb, count: 4900 }],
    children: [node('Documents', 115, 45, 2200)] };
  const progress = level => ({ mode: 'space', currentItem: 'C:\\Users\\Documents\\', directories: 70,
    visited: level.current.count, totalSize: (level.ancestors[0] || level.current).size, elapsedMs: 510,
    skipped: 0, reused: 0, recent: [], engine: 'native', levelJSON: JSON.stringify(level) });
  let finish, stopped = false;
  ipcMain.handle('scan:start', ({ sender }, { mode, refresh }) => {
    if (mode === 'space' && !refresh) return new Promise(resolve => {
      finish = resolve;
      sender.send('scan:progress', progress({ current: partialRoot, ancestors: [], children: [
        { ...users, size: 100 * gb, largeSize: 30 * gb, count: 2500 }, node('下载', 20, 0, 700)] }));
    });
    if (refresh) users.id = 'Users:refreshed';
    return JSON.stringify(mode === 'space'
      ? { mode, level: calls.length > 1 ? many : level, visited: disk.count, totalSize: disk.size, elapsedMs: 2840, skipped: 3, directories: 1230 }
      : { mode: 'quick', items, visited: items.length, directories: 1, elapsedMs: 40 });
  });
  ipcMain.handle('scan:cancel', () => {
    stopped = true;
    finish(JSON.stringify({ mode: 'space', visited: 4900, totalSize: 180 * gb, directories: 70, skipped: 0,
      elapsedMs: 600, level: partial, cancelled: true }));
    finish = undefined;
  });
  ipcMain.handle('space:level', ({ sender }, id) => {
    if (stopped && id === disk.id && users.id === 'Users') {
      return JSON.stringify({ current: partial.ancestors[0], ancestors: [], children: [partial.current, node('下载', 20, 0, 700)] });
    }
    if (finish && id === users.id) {
      setTimeout(() => sender.send('scan:progress', progress(partial)), 60);
      return JSON.stringify({ ...partial, current: { ...partial.current, size: 100 * gb, largeSize: 30 * gb },
        children: [node('Documents', 55, 30, 500)] });
    }
    return JSON.stringify(id === flat.id ? { current: flat, ancestors: [disk], children: [] } : id === disk.id ? level : {
      current: users, ancestors: [disk], children: [node('Documents', 302, 120, 8000), node('Pictures', 68, 25, 2000)],
    });
  });
  ipcMain.handle('space:inspect', (_, id, deep, offset) => {
    if (id === flat.id) {
      assert.equal(deep, false);
      assert.ok(offset === 0 || offset === 50000);
      return JSON.stringify({ mode: 'inspect', folder: 'C:\\批次测试', items: files, visited: 2, elapsedMs: 20,
        directories: 1, offset, hasMore: offset === 0 });
    }
    assert.equal(id, users.id);
    assert.equal(deep, true);
    return JSON.stringify({ mode: 'inspect', folder: 'C:\\Users', items: files, visited: 2, elapsedMs: 20, directories: 1 });
  });
  ipcMain.handle('clean:execute', (_, ids, confirm) => {
    calls.push({ ids, confirm });
    if (ids[0] === 'advice-0') return { paths: [groups[1].path + '\\preview-01.cache'], failed: [], bytes: gb };
    const item = ids[0] === files[0].id ? files[0] : items[0];
    return { paths: [item.path], failed: [], bytes: item.size };
  });
  const win = new BrowserWindow({
    show: false, width: 1180, height: 800,
    webPreferences: { partition: 'ui-verification', preload: path.join(root, 'electron/preload.js'), sandbox: true, backgroundThrottling: false },
  });
  win.webContents.setAudioMuted(true);
  await win.loadFile(path.join(root, 'dist/index.html'));
  await win.webContents.executeJavaScript('(' + exercise.toString() + ')()');
  assert.deepEqual(opened, ['Users', flat.id]);
  assert.deepEqual(sent, [['group-1', 'group-2'], ['group-1', 'group-2']]);
  assert.deepEqual(calls, [{ ids: ['0'], confirm: true }, { ids: ['inspect-0'], confirm: true }, { ids: ['advice-0'], confirm: true }]);
  console.log('目录右键与 AI 建议通过 · 定位、本层映射、摘要确认、保留项禁选、逐个勾选与部分回收');
  console.log('空间地图验证通过 · 实时统计、扫描中下钻、停止后保留当前层、小文件占用、差额、清单确认与回收后失效');
  console.log('界面验证通过 · AI 回复 Markdown 与链接过滤、默认主题与三套猫猫主题、回弹、玩具鸭声音与静音、侧栏彩蛋、万行虚拟列表、位置保留、按来源筛选、跳过与加回、保护项禁选及谨慎项确认');
  win.close();
  app.quit();
}).catch(error => { console.error(error); app.exit(1); });
