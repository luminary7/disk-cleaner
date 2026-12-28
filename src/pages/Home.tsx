import { useState } from 'react';
import {
  ArrowClockwiseIcon, ArrowSquareOutIcon, CaretRightIcon, CheckIcon, FolderOpenIcon,
  HardDrivesIcon, MagnifyingGlassIcon, PawPrintIcon, ScanIcon, ShieldCheckIcon, SquaresFourIcon, TrashSimpleIcon,
} from '@phosphor-icons/react';
import { api, errorText, formatSize, time } from '../shared/utils';
import { Dialog } from '../components/UI';
import { Helper, Mascot } from '../components/Cats';

export interface ScopeProps {
  drives: DriveInfo[];
  selected: string[];
  select: (paths: string[]) => void;
  loading: boolean;
  refresh: () => void;
  start: (mode: ScanMode) => void;
  configure: (mode: ScanMode) => void;
  go: (page: Page) => void;
}

function Drives({ drives, selected, select, refresh, loading }: ScopeProps) {
  const all = drives.map(d => d.path);
  return (
    <section className="drives">
      <div className="row between">
        <h2>扫描范围</h2>
        <div className="row tight">
          {all.length > 1 && <button className="link" onClick={() => select(all.length === selected.length ? [] : all)}>
            {all.length === selected.length ? '取消全选' : '全选磁盘'}</button>}
          <button className="icon" onClick={refresh} aria-label="刷新磁盘" title="刷新磁盘" disabled={loading || !api}>
            <ArrowClockwiseIcon className={loading ? 'spin' : ''} />
          </button>
        </div>
      </div>
      {!drives.length && <div className="drive-placeholder">{!api ? '请在桌面版中选择磁盘并开始扫描'
        : loading ? '正在读取磁盘信息…' : '未找到可用磁盘，请刷新重试'}</div>}
      <div className="drive-grid">
        {drives.map(drive => {
          const checked = selected.includes(drive.path);
          const pct = drive.total ? Math.round((1 - drive.free / drive.total) * 100) : 0;
          return <button key={drive.path} className="drive" aria-pressed={checked} title={drive.label ? drive.label + ' (' + drive.letter + ':)' : drive.path}
            onClick={() => select(checked ? selected.filter(p => p !== drive.path) : [...selected, drive.path])}>
            <i className="charm drive-art" aria-hidden="true" />
            <div className="drive-text">
              <div className="row between">
                <b className="ellipsis">{drive.label || (drive.system ? '系统盘' : '本地磁盘')} ({drive.letter}:)</b>
                <span>{pct}% 已用</span>
              </div>
              <div className={'meter' + (pct >= 90 ? ' full' : '')}>
                <div style={{ width: pct + '%' }}>{pct > 0 && <i className="charm" aria-hidden="true" />}</div>
              </div>
              <div className="capacity"><strong>{formatSize(drive.free)}</strong> 可用，共 {formatSize(drive.total)}</div>
            </div>
            <span className="tick">{checked && <CheckIcon weight="bold" />}</span>
          </button>;
        })}
      </div>
    </section>
  );
}

export function Home({ previous, ...scope }: ScopeProps & { previous?: Session | SpaceSession }) {
  return <div className="home">
    <section className="hero">
      <div className="intro">
        <h1>我的磁盘怎么<em>红红的</em>，<br />是要谈恋爱了吗？</h1>
        <p>找出悄悄占空间的文件，清不清，你说了算。</p>
        <div className="row actions">
          <button className="primary big" disabled={!scope.selected.length || scope.loading} onClick={() => scope.start('quick')}>
            <ScanIcon className="classic-scan" weight="bold" /><PawPrintIcon className="cat-scan" weight="fill" />快速扫描
          </button>
          <button className="glass-button big" disabled={!api || scope.loading} onClick={() => scope.start('large')}>
            <MagnifyingGlassIcon weight="bold" />找大文件
          </button>
        </div>
      </div>
      <Mascot />
    </section>
    <div className="drive-panel glass">
      <Drives {...scope} />
      <footer className="row between">
        <button className="link muted" onClick={() => scope.go('rules')}><ShieldCheckIcon weight="fill" />本地扫描，清理前需确认<CaretRightIcon /></button>
        <button className="link" disabled={!api || scope.loading} onClick={() => scope.start('space')}>
          <SquaresFourIcon weight="fill" />扫描文件夹占用</button>
        {previous ? <button className="link" onClick={() => scope.go(previous.options.mode)}>
          {time(previous.time)} 的扫描结果<CaretRightIcon /></button>
        : <button className="link muted" onClick={() => api?.openRecycleBin()} disabled={!api}><TrashSimpleIcon />打开回收站<ArrowSquareOutIcon /></button>}
      </footer>
    </div>
  </div>;
}

export function Launch({ mode, scope }: { mode: ScanMode; scope: ScopeProps }) {
  const large = mode === 'large';
  const space = mode === 'space';
  return <div className="launch stack">
    <div className="row between">
      <div><h1>{space ? '空间地图' : large ? '大文件分析' : '垃圾清理'}</h1>
        <p>{space ? '按文件夹统计占用，小文件和深层子目录也算在内。' :
          large ? '按大小找出占空间的文件，逐项判断是否需要保留。' : '扫描临时文件、浏览器缓存、应用缓存和系统缓存。'}</p>
      </div>
      <button className="glass-button" onClick={() => scope.go('rules')}><ShieldCheckIcon />扫描规则</button>
    </div>
    <div className="panel glass">
      <Drives {...scope} />
      <footer className="row between">
        <button className="link" disabled={!api} onClick={() => scope.configure(mode)}>{space ? '更改范围或指定文件夹' : large ? '选文件夹或调整大小阈值' : '更改扫描范围'}<CaretRightIcon /></button>
        <button className="primary" disabled={!scope.selected.length || scope.loading} onClick={() => scope.start(mode)}>
          <ScanIcon />{space ? '扫描文件夹占用' : large ? '扫描大文件' : '快速扫描'}</button>
      </footer>
    </div>
    <div className="launch-advice row">
      <Helper job={space ? 'overview' : mode} />
      {space ? <div><h3>从最大的色块开始找</h3>
        <p>色块越大，文件夹占用越多。扫描时就能点击进入下一层，完成或停止后可打开文件清单。受保护路径和链接会跳过。</p></div> :
      <div><h3>{large ? '大文件，先看看再决定' : '先看来源，再决定清什么'}</h3>
        <p>{large ? '默认从 50 MB 开始查找。可以筛出很久未修改的文件，大文件不会自动勾选。' :
          '缓存会按来源汇总。只有符合规则的项目会默认勾选，清理前还能逐个跳过。'}</p></div>}
    </div>
  </div>;
}

export function ScopeDialog({ initial, scope, close, submit }: {
  initial: ScanOptions; scope: ScopeProps; close: () => void; submit: (options: ScanOptions) => void;
}) {
  const large = initial.mode === 'large';
  const space = initial.mode === 'space';
  const [draft, setDraft] = useState(initial);
  const [byFolder, setByFolder] = useState(!!initial.folder);
  const [error, setError] = useState('');
  async function choose() {
    try {
      const folder = await api.chooseFolder();
      if (folder) setDraft({ ...draft, folder });
    } catch (err) { setError(errorText(err)); }
  }
  return <Dialog title={space ? '空间地图' : large ? '扫描大文件' : '垃圾清理'} wide onClose={close} footer={<>
    <button className="secondary" onClick={close}>取消</button>
    <button className="primary" disabled={byFolder ? !draft.folder : !draft.drives.length || scope.loading}
      onClick={() => submit({ ...draft, folder: byFolder ? draft.folder : undefined })}><ScanIcon />开始扫描</button></>}>
    <div className="stack">
      {(large || space) && <div className="segments">
        <button aria-pressed={!byFolder} onClick={() => setByFolder(false)}><HardDrivesIcon />选择磁盘</button>
        <button aria-pressed={byFolder} onClick={() => setByFolder(true)}><FolderOpenIcon />指定文件夹</button>
      </div>}
      {byFolder ? <button className="folder-input" onClick={choose}><FolderOpenIcon />
        <span>{draft.folder || '选择一个本机文件夹'}</span><CaretRightIcon /></button>
        : <Drives {...scope} selected={draft.drives} select={drives => setDraft({ ...draft, drives })} />}
      {space && <p>统计各级目录内所有大小的文件。受保护区域、链接和无权访问的位置会跳过。</p>}
      {large && <>
        <div className="row between"><b>最小文件</b><div className="segments">
          {[50, 100, 500, 1024].map(minMB => <button key={minMB} aria-pressed={draft.minMB === minMB}
            onClick={() => setDraft({ ...draft, minMB })}>{minMB === 1024 ? '1 GB' : minMB + ' MB'}</button>)}
        </div></div>
        {byFolder ? <p>将扫描所选文件夹及全部子目录，跳过受保护区域和链接。</p> :
          <label className="row between"><span><b>深度扫描</b><small>遍历更深的子目录。关闭时最多扫描 7 层。</small></span>
            <input type="checkbox" role="switch" checked={draft.deep} onChange={e => setDraft({ ...draft, deep: e.target.checked })} />
          </label>}
      </>}
      <small>从这里开始会完整重扫。结果页的「刷新结果」会在两分钟内优先重读发生变化的目录。</small>
      {error && <p role="alert">{error}</p>}
    </div>
  </Dialog>;
}
