const { autoUpdater } = require('electron-updater');
const { app } = require('electron');

// 只检查，不在退出时静默安装。保留最近一次状态，切换页面不会丢失进度。
autoUpdater.autoDownload = false;
autoUpdater.autoInstallOnAppQuit = false;
let state = { status: 'idle' };
let publish = () => {};

function set(status, details = {}) {
  state = { status, ...details };
  publish(state);
  return state;
}

function failed(err) {
  const missing = err?.code === 'ERR_UPDATER_CHANNEL_FILE_NOT_FOUND' || /Cannot find latest\.yml/i.test(err?.message);
  return set('error', {
    message: missing ? '当前 GitHub 发布缺少 latest.yml 更新清单，请前往发布页查看。'
      : '未能完成更新，请检查网络或前往发布页。',
  });
}

function init(notify) {
  publish = notify;
  autoUpdater.on('error', failed);
  autoUpdater.on('checking-for-update', () => set('checking'));
  autoUpdater.on('update-available', ({ version }) => set('available', { version }));
  autoUpdater.on('update-not-available', () => set('current'));
  autoUpdater.on('download-progress', ({ percent }) =>
    set('downloading', { version: state.version, percent: Math.round(percent) }));
  autoUpdater.on('update-downloaded', ({ version }) => set('ready', { version }));
}

async function check() {
  if (!app.isPackaged) return set('error', { message: '请在安装版中检查更新' });
  if (['checking', 'downloading', 'ready'].includes(state.status)) return state;
  set('checking');
  try { await autoUpdater.checkForUpdates(); } catch (error) { failed(error); }
  return state;
}

async function download() {
  if (state.status !== 'available') return state;
  set('downloading', { version: state.version, percent: 0 });
  try { await autoUpdater.downloadUpdate(); } catch (error) { failed(error); }
  return state;
}

function install() {
  if (state.status !== 'ready') throw new Error('请等待更新下载完成');
  setImmediate(() => autoUpdater.quitAndInstall());
}

module.exports = { init, check, download, install, get: () => state };
