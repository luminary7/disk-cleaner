import { useEffect, useState } from 'react';
import { ArrowCounterClockwiseIcon, CheckIcon, FolderOpenIcon, TrashSimpleIcon } from '@phosphor-icons/react';
import { api, errorText } from '../shared/utils';
import { Empty } from '../components/UI';
import { CatScene, Helper, themes, type ClassicMode, type Theme } from '../components/Cats';

export function SettingsPage({ settings, save, theme, setTheme, classicMode, setClassicMode, notify }: {
  settings: Settings; save: (value: Settings) => Promise<void>; theme: Theme;
  classicMode: ClassicMode; setClassicMode: (mode: ClassicMode) => void;
  setTheme: (theme: Theme) => void; notify: (text: string) => void;
}) {
  const [saving, setSaving] = useState(false);
  const [sound, setSound] = useState(() => localStorage.catSound !== 'off');
  async function toggle(key: keyof Settings) {
    setSaving(true);
    try { await save({ ...settings, [key]: !settings[key] }); }
    catch (err) { notify(errorText(err)); }
    finally { setSaving(false); }
  }
  return <div className="stack">
    <header className="page-header"><h1>偏好设置</h1><p>更改会自动保存在这台电脑上。</p></header>
    <section className="glass panel">
      <div className="theme-heading row between">
        <h2>外观主题</h2>
        {theme === 'classic' && <div className="segments" role="group" aria-label="默认主题明暗">
          {(['system', 'light', 'dark'] as const).map(mode => <button key={mode} data-mode={mode}
            aria-pressed={classicMode === mode} onClick={() => setClassicMode(mode)}>
            {{ system: '跟随系统', light: '浅色', dark: '深色' }[mode]}
          </button>)}
        </div>}
      </div>
      <div className="theme-gallery">
        {themes.map(({ id, name }) => <button className="theme-choice" data-theme={id} key={id}
          aria-pressed={theme === id} onClick={() => setTheme(id)}>
          <CatScene />
          <span>{name}</span>
          {theme === id && <i className="tick"><CheckIcon weight="bold" /></i>}
        </button>)}
      </div>
      <label className="setting row between"><span><b>捏猫音效</b>
        <small>点一下首页的红红，会发出玩具鸭的吱吱声。关闭声音仍可回弹。</small></span>
        <input type="checkbox" role="switch" aria-label="捏猫音效" checked={sound} onChange={e => {
          localStorage.catSound = e.target.checked ? 'on' : 'off';
          setSound(e.target.checked);
        }} />
      </label>
      <label className="setting row between"><span><b>清理需确认项前尝试创建系统还原点</b>
        <small>仅辅助恢复系统状态，普通文件请从回收站还原。创建失败仍会继续回收。</small></span>
        <input type="checkbox" role="switch" disabled={saving || !api} checked={settings.createRestorePoint} onChange={() => toggle('createRestorePoint')} />
      </label>
      <label className="setting row between"><span><b>启动时检查更新</b>
        <small>安装版会连接 GitHub 检查版本。下载和安装由你决定。</small></span>
        <input type="checkbox" role="switch" disabled={saving || !api} checked={settings.checkUpdates} onChange={() => toggle('checkUpdates')} />
      </label>
    </section>
    <section className="glass panel"><h2>键盘快捷键</h2>
      {['切换主要页面|Ctrl + 1 ~ 5', '搜索扫描结果|Ctrl + F', '连续勾选文件|Shift + 点击', '关闭对话框|Esc'].map(shortcut => {
        const [title, key] = shortcut.split('|');
        return <div className="row between setting" key={key}>{title}<kbd>{key}</kbd></div>;
      })}
    </section>
  </div>;
}

export function History({ canUndo, undo, notify }: { canUndo: boolean; undo: () => void; notify: (text: string) => void }) {
  const [logs, setLogs] = useState<string[]>([]);
  useEffect(() => { api?.getLogs().then(setLogs).catch(err => notify(errorText(err))); }, [canUndo, notify]);
  return <div className="stack">
    <header className="page-header row between">
      <div className="row">
        {!!logs.length && <Helper job="history" />}
        <div><h1>清理记录</h1><p>最近 100 条本地操作。重启应用后请到回收站还原。</p></div>
      </div>
      <button className="glass-button" disabled={!api} onClick={() => api.openLogFolder().then(msg => msg && notify(msg))}><FolderOpenIcon />日志目录</button>
    </header>
    <div className="row">
      <button disabled={!canUndo} className="primary" onClick={undo}><ArrowCounterClockwiseIcon />撤销上次清理</button>
      <button className="glass-button" disabled={!api} onClick={() => api.openRecycleBin()}><TrashSimpleIcon />打开回收站</button>
    </div>
    <div className="glass panel">
      {!logs.length && <Empty icon={<Helper job="history" />} title="暂无清理记录" text="移到回收站或还原成功的文件会显示在这里。" />}
      {logs.map((line, i) => {
        const entry = line.match(/^\[(.+?)\] (restore|trash) \| (.+) \| (\d+) bytes$/);
        return entry ? <div key={i} className="log"><b>{entry[2] === 'trash' ? '已回收' : '已还原'}</b>
          <span title={entry[3]}>{entry[3]}</span><small>{new Date(entry[1]).toLocaleString('zh-CN')}</small></div> : <p key={i}>{line}</p>;
      })}
    </div>
  </div>;
}
