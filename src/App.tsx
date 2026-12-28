import { Activity, Fragment, lazy, Suspense, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import {
  BroomIcon, ChartDonutIcon, CircleNotchIcon, ClockCounterClockwiseIcon, FilesIcon, GearSixIcon,
  InfoIcon, ScanIcon, ShieldCheckIcon, SparkleIcon, SquaresFourIcon, XIcon, type Icon,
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
const SpaceMap = lazy(() => import('./pages/SpaceMap'));
const SpaceAdvice = lazy(() => import('./pages/SpaceAdvice'));
const Assistant = lazy(() => import('./pages/AIAssistant'));
const Rules = lazy(() => import('./pages/ScanRules'));
const About = lazy(() => import('./pages/About'));
const Changes = lazy(() => import('./pages/Changelog'));

const menu: [Page, string, Icon][] = [
  ['home', '智能扫描', ScanIcon], ['quick', '垃圾清理', BroomIcon], ['large', '大文件分析', FilesIcon],
  ['space', '空间地图', SquaresFourIcon], ['overview', '空间概览', ChartDonutIcon],
  ['ai', 'AI 助手', SparkleIcon], ['history', '清理记录', ClockCounterClockwiseIcon],
  ['rules', '扫描规则', ShieldCheckIcon], ['settings', '偏好设置', GearSixIcon], ['about', '关于与更新', InfoIcon],
];
const shortcuts: Page[] = ['home', 'quick', 'large', 'overview', 'ai', 'space'];

type Popup = { kind: 'egg' } | { kind: 'scope'; options: ScanOptions } | { kind: 'file'; item: ScanItem } |
  { kind: 'confirm'; action: 'clean' | 'ai'; items: ScanItem[] } | { kind: 'done'; result: CleanResult } |
  { kind: 'undo' } | { kind: 'restored'; result: RestoreResult };
type Sessions = Partial<Record<Mode | 'inspect', Session>>;

export default function App() {
  const [page, go] = useState<Page>('home');
  const [theme, setTheme] = useState(savedTheme);
  const [classicMode, setClassicMode] = useState(savedClassicMode);
  const [drives, setDrives] = useState<DriveInfo[]>([]);
  const [loading, setLoading] = useState(!!api);
  const [selected, select] = useState<string[]>([]);
  const [sessions, setSessions] = useState<Sessions>({});
  const [space, setSpace] = useState<SpaceSession>();
  const [review, setReview] = useState<CleanupReview>();
  const [focus, setFocus] = useState<Partial<Record<Mode, Focus>>>({});
  const [popup, setPopup] = useState<Popup>();
  const [task, setTask] = useState<Work | 'space'>();
  const browsing = useRef(false);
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
    const listeners = [api.onScanProgress(({ levelJSON, ...progress }) => {
      if (progress.mode !== 'space') return setScanning(progress);
      if (!levelJSON) return;
      const level: SpaceLevel = JSON.parse(levelJSON);
      setSpace(old => old?.currentItem !== undefined ? { ...old, ...progress, mode: 'space', level } : old);
    }), api.onCleanProgress(setCleaning), api.onUpdateStatus(setStatus), api.onBusy(notify)];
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
    const navigate = (e: KeyboardEvent) => {
      if (e.ctrlKey && /^[1-6]$/.test(e.key) && !document.querySelector('dialog[open]')) {
        e.preventDefault();
        go(shortcuts[+e.key - 1]);
      }
    };
    window.addEventListener('keydown', navigate);
    return () => window.removeEventListener('keydown', navigate);
  }, []);

  function close() { setPopup(undefined); }
  function busy() {
    if (task === 'space') {
      close();
      notify('空间地图仍在扫描，请等待完成或先停止扫描。');
    }
    return !!task;
  }
  function defaults(mode: ScanMode): ScanOptions { return { mode, drives: selected, minMB: 50, deep: mode === 'space' }; }
  function configure(mode: ScanMode) {
    if (busy()) return;
    const previous = mode === 'space' ? space : sessions[mode];
    setPopup({ kind: 'scope', options: previous?.options || defaults(mode) });
  }
  async function start(options: ScanOptions) {
    if (busy() || !api) return;
    close();
    setScanning(undefined);
    if (options.mode === 'space') {
      browsing.current = false;
      if (!options.folder) select(options.drives);
      const name = options.folder || (options.drives.length === 1 ? options.drives[0] : '所选磁盘');
      const current = { id: '', name, size: 0, count: 0, ownSize: 0, ownCount: 0, largeSize: 0, virtual: !options.folder && options.drives.length > 1 };
      setSpace({ mode: 'space', options, time: Date.now(), level: { current, ancestors: [], children: [] },
        currentItem: '', visited: 0, directories: 0, skipped: 0, reused: 0, totalSize: 0, matches: 0,
        elapsedMs: 0, engine: 'native', cancelled: false });
      setTask('space');
      go('space');
    } else setTask('scan');
    try {
      const result: ScanResult | SpaceSession = JSON.parse(await api.startScan(options));
      // 刷新后只沿新地图里仍存在的目录返回原位置，不再使用旧编号。
      if (result.mode === 'space' && options.refresh && space && !result.cancelled && !browsing.current) {
        const route = [...space.level.ancestors, space.level.current];
        if (route[0].name === result.level.current.name) {
          for (const node of route.slice(1)) {
            const child = result.level.children.find(item => item.name === node.name);
            if (!child || browsing.current) break;
            result.level = JSON.parse(await api.spaceLevel(child.id));
          }
        }
      }
      options = { ...options, refresh: false };
      if (result.mode === 'space') {
        setSessions(old => ({ ...old, inspect: undefined }));
        setReview(undefined);
        setSpace({ ...result, options, time: Date.now() });
        if (!options.folder) refresh();
      } else {
        if (!options.folder) select(options.drives);
        setSessions(old => ({ ...old, [options.mode]: { ...result, options, time: Date.now() } }));
        setFocus(old => ({ ...old, [options.mode]: undefined }));
        go(options.mode);
      }
      if (result.cancelled) notify('已停止扫描，仅展示已检查的部分。');
    } catch (err) {
      if (options.mode === 'space') setSpace(space);
      fail(err);
      refresh();
    }
    finally { setTask(undefined); }
  }
  async function stopSpace() {
    setSpace(old => old && { ...old, stopping: true });
    try { await api.cancelScan(); }
    catch (err) { setSpace(old => old && { ...old, stopping: false }); fail(err); }
  }
  async function inspect(deep: boolean, offset = 0) {
    if (!space || space.stale || task) return;
    setScanning(undefined);
    setTask('scan');
    try {
      const result: ScanResult & { folder: string } = JSON.parse(await api.inspectFolder(space.level.current.id, deep, offset));
      const options = { ...space.options, folder: result.folder, deep, minMB: 0 };
      setSessions(old => ({ ...old, inspect: { ...result, options, time: Date.now() } }));
      if (result.cancelled) notify('已停止扫描，仅展示已检查的部分。');
    } catch (err) { fail(err); }
    finally { setTask(undefined); }
  }
  async function prepareAdvice(id: string, ownOnly: boolean) {
    if (busy()) return;
    setScanning(undefined);
    setTask('scan');
    try {
      const plan = await api.prepareSpaceAI(id, ownOnly);
      if (!plan.cancelled) setReview(plan);
    } catch (err) { fail(err); }
    finally { setTask(undefined); }
  }
  async function requestAdvice(ids: string[]) {
    if (busy() || !review) return;
    if (ai.config.mode === 'disabled') { go('ai'); return; }
    setTask('ai');
    try {
      const groups: CleanupGroup[] = JSON.parse(await api.analyzeSpace(ids));
      setReview({ ...review, groups });
    } catch (err) { fail(err); }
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
        if (!session) continue;
        const items = change(session.items);
        next[session.mode] = { ...session, items, matches: items.length, totalSize: sum(items) };
      }
      return next;
    });
  }
  const actions: FileActions = {
    detail: item => setPopup({ kind: 'file', item }),
    clean: items => !busy() && setPopup({ kind: 'confirm', action: 'clean', items }),
    analyze: items => !busy() && setPopup({ kind: 'confirm', action: 'ai', items }),
    locate: item => api.openFileLocation(item.id).catch(fail),
  };

  async function submit(action: 'clean' | 'ai', items: ScanItem[]) {
    if (busy()) return;
    close();
    if (action === 'ai' && ai.config.mode === 'disabled') { go('ai'); return; }
    setTask(action);
    setCleaning(undefined);
    const ids = items.map(f => f.id);
    try {
      if (action === 'ai') {
        const updates = await api.analyze(ids);
        setReview(undefined);
        mapResults(list => list.map(f => updates[f.id] ? { ...f, ai: updates[f.id] } : f));
        if (items.length === 1) actions.detail({ ...items[0], ai: updates[ids[0]] });
        else notify('已分析 ' + items.length + ' 个文件。点击星标查看意见。');
      } else {
        const result = await api.executeClean(ids, items.some(f => safety(f) === 'caution'));
        const removed = new Set(result.paths);
        if (removed.size) {
          mapResults(list => list.filter(f => !removed.has(f.path)));
          setReview(old => {
            if (!old || result.rollback) return;
            const groups = old.groups.map(group => {
              if (!group.items) return group;
              const items = group.items.filter(f => !removed.has(f.path));
              return { ...group, items, count: items.length, size: sum(items) };
            }).filter(group => group.count);
            if (groups.some(g => g.recommend)) return { ...old, groups };
          });
          setSpace(old => old && { ...old, stale: true });
          setUndo(!result.rollback);
          refresh();
        }
        setPopup({ kind: 'done', result });
      }
    } catch (err) { fail(err); }
    finally { setTask(undefined); }
  }

  async function restore() {
    if (busy()) return;
    close();
    setTask('restore');
    try {
      const result = await api.restoreItems();
      setReview(undefined);
      setSpace(old => old && { ...old, stale: true });
      setSessions(old => ({ ...old, inspect: undefined }));
      setPopup({ kind: 'restored', result });
      setUndo(false);
      refresh();
    } catch (err) { fail(err); }
    finally { setTask(undefined); }
  }

  const latest = [sessions.quick, sessions.large, space?.stale ? undefined : space]
    .filter(s => !!s).sort((a, b) => b.time - a.time)[0];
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
        {menu.map(([key, label, Icon]) => {
          const active = page === key || (key === 'about' && page === 'changes');
          const shortcut = shortcuts.indexOf(key) + 1;
          return <Fragment key={key}>
            {key === 'settings' && <div className="theme-shortcuts" role="group" aria-label="快速换肤">
              {themes.map(({ id, name }) => <button key={id} data-theme={id} aria-label={'换成' + name}
                aria-pressed={theme === id} title={name} onClick={() => setTheme(id)}><i className="charm" /></button>)}
            </div>}
            <button aria-current={active ? 'page' : undefined} onClick={() => go(key)}
              className={'nav-' + key} title={shortcut ? label + '  Ctrl+' + shortcut : label}>
              {key === 'space' && task === 'space' ? <CircleNotchIcon className="spin" aria-label="扫描中" /> :
                <Icon weight={active ? 'fill' : 'regular'} />}<span>{label}</span>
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
            focus={focus[mode]} onRescan={() => start({ ...session.options, refresh: true })}
            onMap={mode === 'large' ? () => start({ ...session.options, mode: 'space', deep: true }) : undefined} />
            : <Launch mode={mode} scope={scope} />}
        </main>
      </Activity>;
    })}
    {(page === 'space' || space) && <Activity mode={page === 'space' ? 'visible' : 'hidden'}>
      <main className="page page-space">
        {!space ? <Launch mode="space" scope={scope} /> : sessions.inspect && task !== 'space' ?
          <Results key={sessions.inspect.time} session={sessions.inspect} actions={actions}
            scope={() => setSessions(old => ({ ...old, inspect: undefined }))}
            onBatch={space.stale ? undefined : offset => inspect(false, offset)}
            onRescan={space.stale ? undefined : () => inspect(sessions.inspect!.options.deep, sessions.inspect!.offset)} />
          : <Suspense fallback={<div className="empty">正在打开…</div>}>
            {review && task !== 'space' ? <SpaceAdvice review={review} actions={actions}
              service={ai.config.mode === 'disabled' ? '' : ai.active || ai.config.model || '当前 AI 服务'}
              back={() => setReview(undefined)} submit={requestAdvice} /> :
            <SpaceMap key={space.level.current.id} session={space} drives={drives} analyze={prepareAdvice}
              configure={() => configure('space')} rescan={() => start({ ...space.options, refresh: true })}
              inspect={inspect} fail={fail} stop={task === 'space' ? stopSpace : undefined}
              navigate={level => {
                browsing.current = true;
                setSpace(old => old?.level.current.id === space.level.current.id ? { ...old, level } : old);
              }} />}
          </Suspense>}
      </main>
    </Activity>}
    {page !== 'ai' && page !== 'quick' && page !== 'large' && page !== 'space' && <main key={page} className={'page page-' + page}>
      <Suspense fallback={<div className="empty">正在打开…</div>}>
        {page === 'home' && <Home {...scope} previous={latest} />}
        {page === 'overview' && <Overview sessions={sessions} start={scope.start} detail={actions.detail}
          show={(mode, kind, directory, level) => { setFocus(old => ({ ...old, [mode]: { kind, directory, level, key: Date.now() } })); go(mode); }} />}
        {page === 'rules' && <Rules />}
        {page === 'settings' && <SettingsPage settings={settings} save={async value => { await api.saveSettings(value); setSettings(value); }}
          theme={theme} setTheme={setTheme} classicMode={classicMode} setClassicMode={setClassicMode} notify={notify} />}
        {page === 'about' && <About info={info} status={status} go={go} notify={notify} />}
        {page === 'changes' && <Changes />}
        {page === 'history' && <History canUndo={undo} undo={() => !busy() && setPopup({ kind: 'undo' })} notify={notify} />}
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
    {task && task !== 'space' && <Progress task={task} scanning={scanning} cleaning={cleaning}
      cancel={() => (task === 'scan' ? api.cancelScan() : task === 'ai' ? api.cancelAnalysis() : api.cancelClean()).catch(fail)} />}
    {notice && <button role="status" className="toast" onClick={() => setNotice('')}>{notice}<XIcon /></button>}
  </div>;
}
