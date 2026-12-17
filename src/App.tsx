import { Activity, Fragment, lazy, Suspense, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import {
  BroomIcon, ChartDonutIcon, ClockCounterClockwiseIcon, FilesIcon, GearSixIcon,
  InfoIcon, ScanIcon, ShieldCheckIcon, SparkleIcon, XIcon, type Icon,
} from '@phosphor-icons/react';
import { api, errorText, safety, sum } from './shared/utils';
import { Home, Launch, ScopeDialog, type ScopeProps } from './pages/Home';
import { Results, type FileActions, type Focus } from './pages/Results';
import { Completed, Confirm, Detail, Progress, type Work } from './components/Tasks';
import { Dialog } from './components/UI';
import { SettingsPage, History } from './pages/SettingsPage';
import { CatScene, savedClassicMode, savedTheme, themes } from './components/Cats';
import meme from './assets/bqb/homepage.webp';

const Overview = lazy(() => import('./pages/SpaceOverview'));
const Assistant = lazy(() => import('./pages/AIAssistant'));
const Rules = lazy(() => import('./pages/ScanRules'));
const About = lazy(() => import('./pages/About'));
const Changes = lazy(() => import('./pages/Changelog'));

const menu: [Page, string, Icon][] = [
  ['home', '智能扫描', ScanIcon], ['quick', '垃圾清理', BroomIcon], ['large', '大文件分析', FilesIcon],
  ['overview', '空间概览', ChartDonutIcon], ['ai', 'AI 助手', SparkleIcon], ['history', '清理记录', ClockCounterClockwiseIcon],
  ['rules', '扫描规则', ShieldCheckIcon], ['settings', '偏好设置', GearSixIcon], ['about', '关于与更新', InfoIcon],
];

type Popup = { kind: 'egg' } | { kind: 'scope'; options: ScanOptions } | { kind: 'file'; item: ScanItem } |
  { kind: 'confirm'; action: 'clean' | 'ai'; items: ScanItem[] } | { kind: 'done'; result: CleanResult } |
  { kind: 'undo' } | { kind: 'restored'; result: RestoreResult };
type Sessions = Partial<Record<Mode, Session>>;

export default function App() {
  const [page, go] = useState<Page>('home');
  const [theme, setTheme] = useState(savedTheme);
  const [classicMode, setClassicMode] = useState(savedClassicMode);
  const [drives, setDrives] = useState<DriveInfo[]>([]);
  const [loading, setLoading] = useState(!!api);
  const [selected, select] = useState<string[]>([]);
  const [sessions, setSessions] = useState<Sessions>({});
  const [focus, setFocus] = useState<Partial<Record<Mode, Focus>>>({});
  const [popup, setPopup] = useState<Popup>();
  const [task, setTask] = useState<Work>();
  const [scanning, setScanning] = useState<ScanProgress>();
  const [cleaning, setCleaning] = useState<CleanProgress>();
  const [undo, setUndo] = useState(false);
  const [ai, setAi] = useState<AIState>({ presets: [], config: { mode: 'disabled' }, active: '' });
  const [settings, setSettings] = useState<Settings>({ createRestorePoint: true, checkUpdates: true });
  const [info, setInfo] = useState<AppInfo>();
  const [status, setStatus] = useState<UpdateStatus>({ status: 'idle' });
  const [notice, setNotice] = useState('');
  const timer = useRef<number>(0);
  const notify = useCallback((text: string) => {
    setNotice(text);
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setNotice(''), 5000);
  }, []);
  const fail = useCallback((err: unknown) => notify(errorText(err)), [notify]);
  const refresh = useCallback(async () => {
    if (!api) return;
    setLoading(true);
    try {
      const list = await api.detectDrives();
      setDrives(list);
      select(previous => {
        const valid = previous.filter(p => list.some(d => d.path === p));
        return valid.length || !list.length ? valid : [(list.find(d => d.system) || list[0]).path];
      });
    } catch (err) { fail(err); }
    finally { setLoading(false); }
  }, [fail]);

  useEffect(() => {
    if (!api) return;
    refresh();
    api.getSettings().then(setSettings).catch(fail);
    api.getAI().then(setAi).catch(fail);
    api.getAppInfo().then(setInfo).catch(fail);
    api.getUpdate().then(setStatus).catch(fail);
    const listeners = [api.onScanProgress(setScanning), api.onCleanProgress(setCleaning), api.onUpdateStatus(setStatus), api.onBusy(notify)];
    return () => { listeners.forEach(off => off()); window.clearTimeout(timer.current); };
  }, [fail, notify, refresh]);

  useLayoutEffect(() => {
    const media = window.matchMedia('(prefers-color-scheme: dark)');
    const apply = () => {
      const dark = theme === 'moon' || (theme === 'classic' &&
        (classicMode === 'dark' || (classicMode === 'system' && media.matches)));
      document.documentElement.dataset.theme = theme;
      document.documentElement.dataset.appearance = dark ? 'dark' : 'light';
      api?.setDarkTitle?.(dark);
    };
    apply();
    localStorage.themeChoice = theme;
    localStorage.classicMode = classicMode;
    if (theme !== 'classic' || classicMode !== 'system') return;
    media.addEventListener('change', apply);
    return () => media.removeEventListener('change', apply);
  }, [theme, classicMode]);
  useEffect(() => {
    const shortcuts = (e: KeyboardEvent) => {
      if (e.ctrlKey && /^[1-5]$/.test(e.key) && !document.querySelector('dialog[open]')) {
        e.preventDefault();
        go(menu[+e.key - 1][0]);
      }
    };
    window.addEventListener('keydown', shortcuts);
    return () => window.removeEventListener('keydown', shortcuts);
  }, []);

  function close() { setPopup(undefined); }
  function defaults(mode: Mode): ScanOptions { return { mode, drives: selected, minMB: 50, deep: false }; }
  function configure(mode: Mode) { setPopup({ kind: 'scope', options: sessions[mode]?.options || defaults(mode) }); }
  async function start(options: ScanOptions) {
    if (task || !api) return;
    close();
    setScanning(undefined);
    setTask('scan');
    try {
      const result: ScanResult = JSON.parse(await api.startScan(options));
      options = { ...options, refresh: false };
      if (!options.folder) select(options.drives);
      setSessions(old => ({ ...old, [options.mode]: { ...result, options, time: Date.now() } }));
      setFocus(old => ({ ...old, [options.mode]: undefined }));
      go(options.mode);
      if (result.cancelled) notify('已停止扫描，仅展示已检查的部分。');
    } catch (err) { fail(err); refresh(); }
    finally { setTask(undefined); }
  }
  const scope: ScopeProps = {
    drives, selected, select, refresh, loading, configure, go,
    start: mode => selected.length ? start(defaults(mode)) : configure(mode),
  };
  function mapResults(change: (items: ScanItem[]) => ScanItem[]) {
    setSessions(old => {
      const next: Sessions = {};
      for (const session of Object.values(old)) {
        const items = change(session.items);
        next[session.mode] = { ...session, items, matches: items.length, totalSize: sum(items) };
      }
      return next;
    });
  }
  const actions: FileActions = {
    detail: item => setPopup({ kind: 'file', item }),
    clean: items => setPopup({ kind: 'confirm', action: 'clean', items }),
    analyze: items => setPopup({ kind: 'confirm', action: 'ai', items }),
    locate: item => api.openFileLocation(item.id).catch(fail),
  };

  async function submit(action: 'clean' | 'ai', items: ScanItem[]) {
    if (task) return;
    close();
    if (action === 'ai' && ai.config.mode === 'disabled') { go('ai'); return; }
    setTask(action);
    setCleaning(undefined);
    const ids = items.map(f => f.id);
    try {
      if (action === 'ai') {
        const updates = await api.analyze(ids);
        mapResults(list => list.map(f => updates[f.id] ? { ...f, ai: updates[f.id] } : f));
        if (items.length === 1) actions.detail({ ...items[0], ai: updates[ids[0]] });
        else notify('已分析 ' + items.length + ' 个文件。点击星标查看意见。');
      } else {
        const result = await api.executeClean(ids, items.some(f => safety(f) === 'caution'));
        const removed = new Set(result.paths);
        if (removed.size) {
          mapResults(list => list.filter(f => !removed.has(f.path)));
          setUndo(!result.rollback);
          refresh();
        }
        setPopup({ kind: 'done', result });
      }
    } catch (err) { fail(err); }
    finally { setTask(undefined); }
  }

  async function restore() {
    close();
    setTask('restore');
    try {
      const result = await api.restoreItems();
      setPopup({ kind: 'restored', result });
      setUndo(false);
      refresh();
    } catch (err) { fail(err); }
    finally { setTask(undefined); }
  }

  const latest = Object.values(sessions).sort((a, b) => b.time - a.time)[0];
  return <div className="app">
    <div className="titlebar" />
    <aside className="glass sidebar">
      <div className="brand">
        <button className="brand-icon" aria-label="红红的彩蛋" title="戳一戳红红" onClick={() => setPopup({ kind: 'egg' })}>
          <CatScene />
        </button>
        <div>磁盘红红<small>No Red Disk</small></div>
      </div>
      <nav aria-label="主导航">
        {menu.map(([key, label, Icon], index) => {
          const active = page === key || (key === 'about' && page === 'changes');
          return <Fragment key={key}>
            {key === 'settings' && <div className="theme-shortcuts" role="group" aria-label="快速换肤">
              {themes.map(({ id, name }) => <button key={id} data-theme={id} aria-label={'换成' + name}
                aria-pressed={theme === id} title={name} onClick={() => setTheme(id)}><i className="charm" /></button>)}
            </div>}
            <button aria-current={active ? 'page' : undefined} onClick={() => go(key)}
              className={'nav-' + key} title={index < 5 ? label + '  Ctrl+' + (index + 1) : label}>
              <Icon weight={active ? 'fill' : 'regular'} /><span>{label}</span>
              {key === 'about' && ['available', 'ready'].includes(status.status) && <i aria-label="有新版本" />}
            </button>
          </Fragment>;
        })}
      </nav>
    </aside>
    {(['quick', 'large'] as Mode[]).map(mode => {
      const session = sessions[mode];
      if (!session && page !== mode) return null;
      return <Activity key={mode} mode={page === mode ? 'visible' : 'hidden'}>
        <main className={'page page-' + mode}>
          {session ? <Results key={focus[mode]?.key || session.time} session={session} scope={() => configure(mode)} actions={actions}
            focus={focus[mode]} onRescan={() => start({ ...session.options, refresh: true })} />
            : <Launch mode={mode} scope={scope} />}
        </main>
      </Activity>;
    })}
    {page !== 'ai' && page !== 'quick' && page !== 'large' && <main key={page} className={'page page-' + page}>
      <Suspense fallback={<div className="empty">正在打开…</div>}>
        {page === 'home' && <Home {...scope} previous={latest} />}
        {page === 'overview' && <Overview sessions={sessions} start={scope.start} detail={actions.detail}
          show={(mode, kind, directory, level) => { setFocus(old => ({ ...old, [mode]: { kind, directory, level, key: Date.now() } })); go(mode); }} />}
        {page === 'rules' && <Rules />}
        {page === 'settings' && <SettingsPage settings={settings} save={async value => { await api.saveSettings(value); setSettings(value); }}
          theme={theme} setTheme={setTheme} classicMode={classicMode} setClassicMode={setClassicMode} notify={notify} />}
        {page === 'about' && <About info={info} status={status} go={go} notify={notify} />}
        {page === 'changes' && <Changes />}
        {page === 'history' && <History canUndo={undo} undo={() => setPopup({ kind: 'undo' })} notify={notify} />}
      </Suspense>
    </main>}
    <Activity mode={page === 'ai' ? 'visible' : 'hidden'}>
      <main className="page page-ai"><Suspense fallback={null}><Assistant value={ai} go={go}
        update={async value => { await api.saveAI(value); setAi(value); }}
        clear={async () => { await api.clearAnalysisCache(); mapResults(list => list.map(f => ({ ...f, ai: undefined }))); notify('已清除 AI 分析缓存'); }} /></Suspense></main>
    </Activity>
    {popup?.kind === 'egg' && <Dialog title="被你发现了" onClose={close}>
      <div className="egg"><img src={meme} alt="旧版红脸猫" /><h3>脸红是心动，盘红是真满。</h3>
        <p>我只是换了个壳，没换猫。</p></div>
    </Dialog>}
    {popup?.kind === 'scope' && <ScopeDialog initial={popup.options} scope={scope} close={close} submit={start} />}
    {popup?.kind === 'file' && <Detail item={popup.item} close={close} locate={() => actions.locate(popup.item)}
      analyze={() => actions.analyze([popup.item])} clean={() => actions.clean([popup.item])} />}
    {popup?.kind === 'confirm' && <Confirm items={popup.items} type={popup.action} close={close}
      submit={items => submit(popup.action, items)} useRestorePoint={settings.createRestorePoint} configured={ai.config.mode !== 'disabled'} />}
    {popup?.kind === 'done' && <Completed result={popup.result} close={close} restore={() => setPopup({ kind: 'undo' })} />}
    {popup?.kind === 'undo' && <Dialog title="撤销上次清理？" onClose={close} footer={<>
      <button className="secondary" onClick={close}>先不撤销</button><button className="primary" onClick={restore}>尝试还原</button></>}>
      <p>仅还原回收站里可以准确匹配的文件。如果原位置已有同名文件，将跳过该项。</p></Dialog>}
    {popup?.kind === 'restored' && <Dialog title={'已还原 ' + popup.result.restored + ' 项'} onClose={close}>
      <p>{popup.result.failed ? popup.result.failed + ' 项未确认还原，请在回收站检查。' : '还原完成，请重新扫描以更新结果。'}</p>
      <button className="link" onClick={() => api.openRecycleBin()}>打开回收站</button></Dialog>}
    {task && <Progress task={task} scanning={scanning} cleaning={cleaning}
      cancel={() => (task === 'scan' ? api.cancelScan() : task === 'ai' ? api.cancelAnalysis() : api.cancelClean()).catch(fail)} />}
    {notice && <button role="status" className="toast" onClick={() => setNotice('')}>{notice}<XIcon /></button>}
  </div>;
}
