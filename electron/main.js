const { app, BrowserWindow, ipcMain, shell, Menu, dialog, screen } = require('electron');
const path = require('node:path');
const { execFile } = require('node:child_process');
const { createOperations } = require('./operations');
const { getDetails } = require('./file-operator');
const { detectDrives } = require('./scanner');
const { ask } = require('./ai-provider');
const Store = require('./store');
const logger = require('./logger');
const updater = require('./updater');

const isDev = !app.isPackaged && process.env.NODE_ENV === 'development';
let win, operations;
function send(channel, value) {
  if (win && !win.isDestroyed()) win.webContents.send(channel, value);
}

function createWindow() {
  Menu.setApplicationMenu(null);
  const { width, height } = screen.getPrimaryDisplay().workAreaSize;
  win = new BrowserWindow({
    width: Math.min(width, 1180), height: Math.min(height, 800),
    minWidth: Math.min(width, 840), minHeight: Math.min(height, 600),
    show: false, backgroundColor: '#eaf2ff',
    title: '我的磁盘怎么红红的，是要谈恋爱了吗',
    titleBarStyle: 'hidden', titleBarOverlay: { color: '#00000000', symbolColor: '#344160', height: 42 },
    icon: path.join(__dirname, isDev ? '../public/icon.png' : '../dist/icon.png'),
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true },
  });
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', event => event.preventDefault());
  win.once('ready-to-show', () => win.show());
  win.on('close', event => {
    if (['clean', 'restore'].includes(operations.busy())) {
      event.preventDefault();
      send('app:busy', '正在处理文件，请等操作结束后再关闭窗口');
    } else operations.cancel('scan');
  });
  win.on('closed', () => { win = null; });
  if (isDev) win.loadURL('http://localhost:5173');
  else win.loadFile(path.join(__dirname, '../dist/index.html'));
}

function registerIPC(store) {
  function handle(channel, action) {
    ipcMain.handle(channel, (event, ...args) => {
      if (event.senderFrame !== win?.webContents.mainFrame) throw new Error('无效窗口');
      return action(...args);
    });
  }
  let available = [];
  const chosenFolders = new Set();
  handle('drives:detect', async () => {
    available = await detectDrives();
    return available;
  });
  handle('scan:choose-folder', async () => {
    const result = await dialog.showOpenDialog(win, { title: '选择扫描范围', properties: ['openDirectory'] });
    if (result.canceled) return null;
    const dir = result.filePaths[0];
    if (!/^[a-z]:\\/i.test(dir)) throw new Error('请选择本机文件夹');
    chosenFolders.add(dir);
    return dir;
  });
  handle('scan:start', ({ mode, drives, folder, minMB, deep, refresh }) => {
    if (!['quick', 'large', 'space'].includes(mode)) throw new Error('扫描类型无效');
    if (folder) {
      if (mode === 'quick' || !chosenFolders.has(folder)) throw new Error('请重新选择文件夹');
    } else if (!Array.isArray(drives) || !drives.length || drives.some(root => !available.some(d => d.path === root))) {
      throw new Error('磁盘列表已变化，请刷新后重新选择');
    }
    if (mode === 'large' && ![50, 100, 500, 1024].includes(minMB)) throw new Error('请选择大文件阈值');
    // 一次传送 JSON 字符串，避免跨隔离桥逐字段代理数万条对象。
    return operations.scan({ mode, drives, folder, minMB, deep: deep === true, refresh: refresh === true }).then(JSON.stringify);
  });
  handle('space:level', id => JSON.stringify(operations.spaceLevel(id)));
  handle('space:prepare-ai', (id, ownOnly) => operations.prepareSpaceAI(id, ownOnly === true));
  handle('space:analyze', ids => operations.analyzeSpace(ids).then(JSON.stringify));
  handle('space:open', operations.openSpaceFolder);
  handle('space:inspect', (id, deep, offset) => operations.inspect(id, deep === true, offset).then(JSON.stringify));
  handle('scan:cancel', () => operations.cancel('scan'));
  handle('clean:execute', operations.clean);
  handle('clean:cancel', () => operations.cancel('clean'));
  handle('clean:restore', operations.restore);
  handle('file:detail', id => getDetails(operations.selected([id])[0]));
  handle('shell:locate', id => shell.showItemInFolder(operations.selected([id])[0].path));
  handle('shell:external', url => {
    const target = new URL(url);
    if (target.protocol !== 'https:') throw new Error('仅支持 HTTPS 链接');
    return shell.openExternal(target.href);
  });
  handle('shell:recycle', () => { execFile('explorer.exe', ['shell:RecycleBinFolder'], { windowsHide: true }); });
  handle('log:get', logger.readLogs);
  handle('log:open-folder', () => shell.openPath(logger.getLogsDir()));

  handle('settings:get', () => ({ createRestorePoint: true, checkUpdates: true, ...store.get('settings', {}) }));
  handle('settings:save', settings => store.set('settings', settings));
  handle('ai:get', () => {
    const config = store.get('aiConfig', { mode: 'disabled' });
    const presets = [...store.get('aiPresets', [])];
    let active = store.get('aiActivePreset', '');
    // 旧版可能只保存了正在使用的配置，停用时仍要保留。
    if (config.mode !== 'disabled' && config.apiKey && !presets.some(p => p.name === active)) {
      active = '原有配置';
      while (presets.some(p => p.name === active)) active += ' 1';
      presets.push({ ...config, name: active });
    }
    return { config, presets, active };
  });
  handle('ai:save', ({ config, presets, active }) => store.update({
    aiConfig: config, aiPresets: presets, aiActivePreset: active,
  }));
  handle('ai:test', config => ask(config, [{ role: 'user', content: '回复 OK' }], 30));
  handle('ai:chat', messages => ask(store.get('aiConfig', {}), messages));
  handle('ai:analyze', operations.analyze);
  handle('ai:cancel', () => operations.cancel('ai'));
  handle('ai:clear-cache', operations.clearCache);
  handle('app:title-theme', dark => {
    win.setTitleBarOverlay({ color: '#00000000', symbolColor: dark ? '#e3efff' : '#344160', height: 42 });
  });
  handle('app:info', () => ({
    version: app.getVersion(), packaged: app.isPackaged, electron: process.versions.electron,
    chrome: process.versions.chrome, node: process.versions.node,
  }));
  handle('update:get', updater.get);
  handle('update:check', updater.check);
  handle('update:download', updater.download);
  handle('update:install', () => {
    if (operations.busy()) throw new Error('请在操作完成后再重启安装');
    updater.install();
  });
}

app.whenReady().then(() => {
  const store = new Store();
  operations = createOperations(store, send);
  registerIPC(store);
  updater.init(status => send('update:status', status));
  createWindow();
  if (app.isPackaged && store.get('settings', {}).checkUpdates !== false) {
    setTimeout(() => { if (win && updater.get().status === 'idle') updater.check(); }, 5000);
  }
});
app.on('window-all-closed', () => app.quit());
