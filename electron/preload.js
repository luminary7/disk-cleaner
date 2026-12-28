const { contextBridge, ipcRenderer } = require('electron');

const invoke = channel => (...args) => ipcRenderer.invoke(channel, ...args);
const listen = channel => callback => {
  const handler = (_, value) => callback(value);
  ipcRenderer.on(channel, handler);
  return () => ipcRenderer.removeListener(channel, handler);
};

contextBridge.exposeInMainWorld('electronAPI', {
  detectDrives: invoke('drives:detect'),
  chooseFolder: invoke('scan:choose-folder'),
  startScan: invoke('scan:start'),
  spaceLevel: invoke('space:level'),
  prepareSpaceAI: invoke('space:prepare-ai'),
  analyzeSpace: invoke('space:analyze'),
  openSpaceFolder: invoke('space:open'),
  inspectFolder: invoke('space:inspect'),
  cancelScan: invoke('scan:cancel'),
  onScanProgress: listen('scan:progress'),
  executeClean: invoke('clean:execute'),
  cancelClean: invoke('clean:cancel'),
  restoreItems: invoke('clean:restore'),
  onCleanProgress: listen('clean:progress'),
  getDetails: invoke('file:detail'),
  openFileLocation: invoke('shell:locate'),
  openExternal: invoke('shell:external'),
  openRecycleBin: invoke('shell:recycle'),
  getLogs: invoke('log:get'),
  openLogFolder: invoke('log:open-folder'),
  getSettings: invoke('settings:get'),
  saveSettings: invoke('settings:save'),
  getAI: invoke('ai:get'),
  saveAI: invoke('ai:save'),
  testAI: invoke('ai:test'),
  sendAIMessage: invoke('ai:chat'),
  analyze: invoke('ai:analyze'),
  cancelAnalysis: invoke('ai:cancel'),
  clearAnalysisCache: invoke('ai:clear-cache'),
  setDarkTitle: invoke('app:title-theme'),
  getAppInfo: invoke('app:info'),
  onBusy: listen('app:busy'),
  getUpdate: invoke('update:get'),
  checkForUpdates: invoke('update:check'),
  downloadUpdate: invoke('update:download'),
  installUpdate: invoke('update:install'),
  onUpdateStatus: listen('update:status'),
});
