/// <reference types="vite/client" />

declare global {
  type Mode = 'quick' | 'large';
  type Page = 'home' | Mode | 'overview' | 'ai' | 'history' | 'rules' | 'settings' | 'about' | 'changes';
  type Safety = 'safe' | 'caution' | 'keep';
  type Category = 'temp' | 'browser' | 'app' | 'system' | 'large-file';

  interface Analysis {
    safety: Safety;
    reason: string;
    type: string;
    purpose: string;
  }

  interface ScanItem {
    id: string;
    name: string;
    path: string;
    category: Category;
    size: number;
    mtimeMs: number;
    safety: Safety;
    description: string;
    ai?: Analysis;
  }

  interface FileDetails { reason: string; changed: boolean; created?: number; accessed?: number }
  interface ScanOptions {
    mode: Mode;
    drives: string[];
    folder?: string;
    minMB: number;
    deep: boolean;
    refresh?: boolean;
  }

  interface ScanStats {
    mode: Mode;
    visited: number;
    reused: number;
    directories: number;
    skipped: number;
    matches: number;
    totalSize: number;
    engine: 'native' | 'node';
    elapsedMs: number;
  }
  interface ScanProgress extends ScanStats { currentItem: string; recent: ScanItem[] }
  interface ScanResult extends ScanStats { items: ScanItem[]; cancelled: boolean }
  interface Session extends ScanResult { options: ScanOptions; time: number }
  interface DriveInfo { letter: string; path: string; label: string; system: boolean; free: number; total: number }

  interface CleanProgress { current: number; total: number; currentItem: string }
  interface RestoreResult { restored: number; failed: number }
  interface CleanResult {
    paths: string[];
    bytes: number;
    failed: { name: string; error: string }[];
    cancelled: boolean;
    rollback?: RestoreResult;
    restorePoint?: { success: boolean; message: string };
  }

  interface Settings { createRestorePoint: boolean; checkUpdates: boolean }
  interface AIConfig {
    mode: 'disabled' | 'preset' | 'custom';
    provider?: keyof typeof import('../electron/providers.json');
    endpoint?: string;
    apiKey?: string;
    model?: string;
  }
  interface Preset extends AIConfig { name: string }
  interface AIState { config: AIConfig; presets: Preset[]; active: string }
  interface ChatMessage { role: 'user' | 'assistant'; content: string }

  interface UpdateStatus {
    status: 'idle' | 'checking' | 'available' | 'current' | 'downloading' | 'ready' | 'error';
    version?: string;
    message?: string;
    percent?: number;
  }
  interface AppInfo { version: string; packaged: boolean; electron: string; chrome: string; node: string }
  type Listener<T> = (callback: (data: T) => void) => () => void;
  interface ElectronAPI {
    detectDrives(): Promise<DriveInfo[]>;
    chooseFolder(): Promise<string | null>;
    startScan(options: ScanOptions): Promise<string>;
    cancelScan(): Promise<void>;
    onScanProgress: Listener<ScanProgress>;
    executeClean(ids: string[], confirmCaution: boolean): Promise<CleanResult>;
    cancelClean(): Promise<void>;
    restoreItems(): Promise<RestoreResult>;
    onCleanProgress: Listener<CleanProgress>;
    getDetails(id: string): Promise<FileDetails>;
    openFileLocation(id: string): Promise<void>;
    openExternal(url: string): Promise<void>;
    openRecycleBin(): Promise<void>;
    getLogs(): Promise<string[]>;
    openLogFolder(): Promise<string>;
    getSettings(): Promise<Settings>;
    saveSettings(settings: Settings): Promise<void>;
    getAI(): Promise<AIState>;
    saveAI(state: AIState): Promise<void>;
    testAI(config: AIConfig): Promise<string>;
    sendAIMessage(messages: ChatMessage[]): Promise<string>;
    analyze(ids: string[]): Promise<Record<string, Analysis>>;
    cancelAnalysis(): Promise<void>;
    clearAnalysisCache(): Promise<void>;
    setDarkTitle(dark: boolean): Promise<void>;
    getAppInfo(): Promise<AppInfo>;
    onBusy: Listener<string>;
    getUpdate(): Promise<UpdateStatus>;
    checkForUpdates(): Promise<UpdateStatus>;
    downloadUpdate(): Promise<UpdateStatus>;
    installUpdate(): Promise<void>;
    onUpdateStatus: Listener<UpdateStatus>;
  }
  interface Window { electronAPI: ElectronAPI }
}

export {};
