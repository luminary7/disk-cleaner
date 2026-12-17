// 在隐藏的 Electron 窗口内检查生产页面与真实 preload。所有 IPC 均指向本地样本。
const { app, BrowserWindow, ipcMain } = require('electron');
const path = require('node:path');
const assert = require('node:assert/strict');
const root = path.resolve(__dirname, '..');
app.disableHardwareAcceleration();
app.setPath('userData', path.join(root, '.cache', 'ui-test'));

async function exercise() {
  const find = selector => document.querySelector(selector);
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
}

app.whenReady().then(async () => {
  const drive = { letter: 'C', path: 'C:\\', system: true, free: 1e9, total: 2e9 };
  const items = Array.from({ length: 10000 }, (_, i) => ({
    id: String(i), path: 'C:\\样本\\' + i + '.tmp', name: i + '.tmp', size: i + 1024, mtimeMs: 1000,
    category: 'app', description: i < 2 ? '微信缓存' : 'QQ 缓存', safety: i === 0 ? 'caution' : i === 1 ? 'keep' : 'safe',
  }));
  const calls = [];
  const responses = {
    'drives:detect': [drive], 'app:info': {}, 'app:title-theme': null, 'settings:get': {},
    'ai:get': { config: { mode: 'preset', model: '本地测试' }, presets: [] }, 'update:get': { status: 'idle' },
    'ai:chat': [
      '### 判断缓存能不能清', '1. **确认它是什么缓存**：查看 `C:\\Cache`。', '2. **看位置和占用**。',
      '', '> 请先确认用途。', '', '```text', 'C:\\Cache', '```', '',
      '| 类型 | 建议 |', '| --- | --- |', '| 存档 | 保留 |', '',
      '[参考](https://example.org/) [不安全](javascript:alert) [本地](file:///C:/test)',
      '![图片](https://example.org/test.png) <img src=x onerror=alert(1)>',
    ].join('\n'),
    'scan:start': JSON.stringify({ mode: 'quick', items, visited: items.length, directories: 1, elapsedMs: 40 }),
  };
  for (const [name, data] of Object.entries(responses)) ipcMain.handle(name, () => data);
  ipcMain.handle('clean:execute', (_, ids, confirm) => {
    calls.push({ ids, confirm });
    return { paths: [items[0].path], failed: [], bytes: items[0].size };
  });
  const win = new BrowserWindow({
    show: false, width: 1180, height: 800,
    webPreferences: { partition: 'ui-verification', preload: path.join(root, 'electron/preload.js'), sandbox: true, backgroundThrottling: false },
  });
  win.webContents.setAudioMuted(true);
  await win.loadFile(path.join(root, 'dist/index.html'));
  await win.webContents.executeJavaScript('(' + exercise.toString() + ')()');
  assert.deepEqual(calls, [{ ids: ['0'], confirm: true }]);
  console.log('界面验证通过 · AI 回复 Markdown 与链接过滤、默认主题与三套猫猫主题、回弹、玩具鸭声音与静音、侧栏彩蛋、万行虚拟列表、位置保留、按来源筛选、跳过与加回、保护项禁选及谨慎项确认');
  win.close();
  app.quit();
}).catch(error => { console.error(error); app.exit(1); });
