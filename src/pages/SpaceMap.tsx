import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowClockwiseIcon, ArrowUpIcon, CaretRightIcon, CircleNotchIcon, FilesIcon, FolderIcon, FolderOpenIcon, InfoIcon, MagnifyingGlassIcon,
  SlidersHorizontalIcon, SparkleIcon, SquaresFourIcon, StopIcon, XIcon,
} from '@phosphor-icons/react';
import { Helper } from '../components/Cats';
import { Empty } from '../components/UI';
import { api, count, duration, formatSize, inspectLimit, location, time } from '../shared/utils';

const colors = ['var(--chart-main)', 'var(--chart-next)', '#aa87f8', '#ffab55', '#ed7894', '#48b9dc', '#8595e5', '#81b769'];
type Entry = Pick<SpaceNode, 'id' | 'name' | 'size' | 'count' | 'largeSize' | 'omitted'> & { color: string };
type Tile = Entry & { x: number; y: number; width: number; height: number };
type MenuTarget = Pick<SpaceNode, 'id' | 'name' | 'virtual' | 'omitted'>;

// 沿较长的一边按字节数分割，保留每一块的面积比例。小块合并后仍可在列表逐项查看。
function layout(entries: Entry[], total: number) {
  const tiles: Tile[] = [];
  // 只在分割方式和排列顺序不变时平滑缩放，换位时直接重排，避免色块交叉。
  let structure = '';
  function split(rows: Entry[], size: number, x: number, y: number, width: number, height: number) {
    if (rows.length === 1) {
      structure += '[' + rows[0].id + ']';
      tiles.push({ ...rows[0], x, y, width, height });
      return;
    }
    let n = 1, left = rows[0].size;
    while (n < rows.length - 1 && Math.abs(size / 2 - left - rows[n].size) < Math.abs(size / 2 - left)) {
      left += rows[n++].size;
    }
    if (width * 1.4 >= height) {
      structure += 'x';
      const w = width * left / size;
      split(rows.slice(0, n), left, x, y, w, height);
      split(rows.slice(n), size - left, x + w, y, width - w, height);
    } else {
      structure += 'y';
      const h = height * left / size;
      split(rows.slice(0, n), left, x, y, width, h);
      split(rows.slice(n), size - left, x, y + h, width, height - h);
    }
  }
  const shown = entries.slice(0, 12).filter((item, i) => item.size > 0 && (i < 6 || item.size >= total * .023));
  const rest = total - shown.reduce((sum, item) => sum + item.size, 0);
  const cut = shown.length;
  if (rest > 0) {
    const others = entries.slice(cut);
    const remaining = others.reduce((sum, item) => sum + (item.omitted || 1), 0);
    shown.push(others.length === 1 ? others[0] : { id: 'others', name: '其他 ' + count(remaining) + ' 项',
      size: rest, largeSize: others.reduce((sum, item) => sum + item.largeSize, 0),
      count: others.reduce((sum, item) => sum + item.count, 0), color: '#8b9cb6' });
  }
  if (shown.length) split(shown, total, 0, 0, 100, 100);
  return { tiles, cut, structure };
}

function Totals({ session, drives }: { session: SpaceSession; drives: DriveInfo[] }) {
  const { current, ancestors } = session.level;
  const { size, largeSize } = current;
  const paths = current.virtual && !session.options.folder ? session.options.drives : [current.name];
  const disks = drives.filter(d => paths.includes(d.path));
  const used = disks.length && disks.length === paths.length ? disks.reduce((sum, d) => sum + d.total - d.free, 0) : null;
  const small = size - largeSize;
  const scale = Math.max(size, used || 0, 1);
  return <section className="space-stats">
    <div className="row between">
      {used !== null && <div><small>磁盘已用</small><strong>{formatSize(used)}</strong></div>}
      <div><small>{ancestors.length && used === null ? '当前文件夹' : '已统计'}</small><strong>{formatSize(size)}</strong></div>
      <div><small><i />小于 50 MB</small><strong>{formatSize(small)}</strong></div>
      <div><small><i />至少 50 MB</small><strong>{formatSize(largeSize)}</strong></div>
      {used === null ? <div><small>文件数量</small><strong>{count(current.count)}</strong></div> :
        <div><small><i />{used < size ? '统计超出' : session.currentItem !== undefined ? '当前差额' : '统计差额'}</small><strong>{formatSize(Math.abs(used - size))}</strong></div>}
      <button className="icon mini" aria-label="统计口径" title="为什么和磁盘已用不一样？" popoverTarget="space-explain"><InfoIcon /></button>
    </div>
    <div className="space-meter"><i style={{ width: small / scale * 100 + '%' }} /><i style={{ width: largeSize / scale * 100 + '%' }} /></div>
    <div className="popover" id="space-explain" popover="auto">
      <b>为什么和磁盘已用不一样？</b>
      <p>地图按文件大小相加，包含子目录和受保护的文件类型，跳过受保护路径、链接及无法读取的位置。大文件部分包含深层目录，可能比默认的大文件扫描更多。</p>
      <p>系统保留、回收站、硬链接、压缩及稀疏文件都会影响差额，文件总大小也可能超过磁盘已用。差额不能作为可清理量。</p>
      <p>{!current.id ? '正在读取目录…' : session.engine === 'native' ? 'Windows 原生扫描' : '兼容扫描'}，检查了 {count(session.directories)} 个目录，读取受限 {count(session.skipped)} 处。{session.reused > 0 && '其中 ' + count(session.reused) + ' 个目录复用了索引。'}</p>
    </div>
  </section>;
}

export default function SpaceMap({ session, drives, configure, rescan, navigate, inspect, fail, stop, analyze }: {
  session: SpaceSession; drives: DriveInfo[]; configure: () => void; rescan: () => void; stop?: () => void;
  navigate: (level: SpaceLevel) => void; inspect: (deep: boolean) => void; fail: (error: unknown) => void;
  analyze: (id: string, ownOnly: boolean) => void;
}) {
  const { current, ancestors, children } = session.level;
  const parent = ancestors[ancestors.length - 1];
  const [busy, setBusy] = useState(false);
  const [active, setActive] = useState('');
  const [query, setQuery] = useState('');
  const [others, setOthers] = useState(false);
  const [limit, setLimit] = useState(60);
  const [menu, setMenu] = useState<{ target: MenuTarget; x: number; y: number }>();
  const menuRef = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const panel = menuRef.current;
    if (!menu || !panel) return;
    panel.style.left = Math.max(8, Math.min(menu.x, window.innerWidth - panel.offsetWidth - 8)) + 'px';
    panel.style.top = Math.max(45, Math.min(menu.y, window.innerHeight - panel.offsetHeight - 8)) + 'px';
    panel.querySelector<HTMLButtonElement>('button:enabled')?.focus({ preventScroll: true });
    const close = () => setMenu(undefined);
    const outside = (event: Event) => { if (!panel.contains(event.target as Node)) close(); };
    const press = (event: KeyboardEvent) => {
      if (event.key === 'Escape' || event.ctrlKey) close();
      if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
        event.preventDefault();
        const buttons = panel.querySelectorAll<HTMLButtonElement>('button:enabled');
        const index = Array.from(buttons).findIndex(button => button === document.activeElement);
        buttons[(index + (event.key === 'ArrowUp' ? -1 : 1) + buttons.length) % buttons.length]?.focus();
      }
    };
    const events = new AbortController();
    const { signal } = events;
    document.addEventListener('pointerdown', outside, { signal, capture: true });
    document.addEventListener('click', outside, { signal, capture: true });
    document.addEventListener('focusin', outside, { signal });
    document.addEventListener('keydown', press, { signal });
    window.addEventListener('blur', close, { signal });
    window.addEventListener('resize', close, { signal });
    return () => events.abort();
  }, [menu]);
  const { entries, tiles, cut, structure } = useMemo(() => {
    // 扫描期间排行会变化，同一目录的色块按稳定编号着色。
    const entries: Entry[] = children.map(({ id, name, size, count, largeSize, omitted }, index) => {
      const number = Number(id.slice(id.lastIndexOf(':') + 1));
      const color = omitted ? '#8b9cb6' : colors[(Number.isInteger(number) ? number : index) % colors.length];
      return { id, name, size, count, largeSize, color, omitted };
    });
    if (current.ownCount) {
      entries.push({ id: 'own', name: '本层文件', size: current.ownSize, count: current.ownCount, color: '#e6a241',
        largeSize: current.largeSize - children.reduce((sum, item) => sum + item.largeSize, 0) });
      entries.sort((a, b) => b.size - a.size);
    }
    return { entries, ...layout(entries, current.size) };
  }, [children, current]);
  const rows = useMemo(() => {
    const search = query.trim().toLowerCase();
    const list = others ? entries.slice(cut) : entries;
    return search ? list.filter(item => item.name.toLowerCase().includes(search)) : list;
  }, [entries, query, others, cut]);
  const disk = /^[a-z]:\\$/i.test(current.name);
  const deep = !disk && !current.virtual && current.count <= inspectLimit && children.length > 0;
  const path = [...ancestors, current].filter(item => !item.virtual).map(item => item.name).join('\\').replace(/\\+/g, '\\');
  async function open(id: string) {
    if (busy) return;
    if (id === 'own') return !stop && inspect(false);
    if (id === 'others') {
      setOthers(true);
      setLimit(60);
      setQuery('');
      return;
    }
    setBusy(true);
    try { navigate(JSON.parse(await api.spaceLevel(id))); }
    catch (err) { fail(err); }
    finally { setBusy(false); }
  }
  function describe(item: Entry) {
    return [item.name, formatSize(item.size), '小于 50 MB 的文件合计 ' + formatSize(item.size - item.largeSize), count(item.count) + ' 个文件',
      (current.size ? item.size / current.size * 100 : 0).toFixed(1) + '%'].join(' · ');
  }
  const range = location(session.options);
  const folderCount = children.reduce((sum, item) => sum + (item.omitted || 1), 0);
  const readOnly = (item: Entry) => !!item.omitted || (!!stop && item.id === 'own');
  function context(event: React.MouseEvent, target: MenuTarget) {
    event.preventDefault();
    if (!target.id || target.virtual) return;
    const anchor = event.currentTarget.getBoundingClientRect();
    setMenu({ target, x: event.clientX || anchor.left, y: event.clientY || anchor.bottom });
  }
  function explore(id: string) {
    setMenu(undefined);
    api.openSpaceFolder(id).catch(fail);
  }
  // 合并项没有自己的磁盘路径，本层文件归属当前目录。
  const grouped = menu?.target.id === 'others' || !!menu?.target.omitted;
  const ownOnly = menu?.target.id === 'own';
  const targetId = grouped || ownOnly ? current.id : menu?.target.id;
  return <div className={'results space-map' + (stop ? ' scanning' : '')}>
    <header className="row between page-header">
      <div className="result-title row">
        <Helper job="overview" />
        <div className="shrink"><h1>空间地图</h1>
          <p className="ellipsis" title={range}>
            {session.cancelled && <strong className="warning">部分结果 · </strong>}
            {range} · {stop ? '已统计 ' + formatSize(session.totalSize) : time(session.time)} · {duration(session.elapsedMs)}
          </p>
        </div>
      </div>
      {stop ? <div className="row">
        <span className="row tight space-live"><CircleNotchIcon className="spin" weight="bold" />
          {session.stopping ? '正在停止' : '实时扫描中'}</span>
        <button className="glass-button space-stop" disabled={session.stopping} onClick={stop}><StopIcon weight="fill" />停止扫描</button>
      </div> : <div className="row">
        {!session.stale && !current.virtual && <button className="glass-button space-ai" disabled={!current.count}
          title="分析当前目录和子目录，列出可清理候选项" onClick={() => analyze(current.id, false)}>
          <SparkleIcon weight="fill" />AI 清理建议</button>}
        <button className="glass-button" onClick={configure}><SlidersHorizontalIcon />扫描范围</button>
        <button className="primary" onClick={rescan}><ArrowClockwiseIcon />刷新地图</button>
      </div>}
    </header>
    <section className="glass file-panel">
      {session.stale ? <div className="space-stale"><Empty icon={<SquaresFourIcon />} title="文件已变动，请刷新地图"
        text="回收或还原后，需要重新统计文件夹的大小。"><button className="primary" onClick={rescan}>重新统计</button></Empty></div> : <>
        <Totals session={session} drives={drives} />
        <nav className="space-path row tight" aria-label="当前目录">
          <button className="icon space-up" disabled={!parent} onClick={() => open(parent.id)} title="返回上一级" aria-label="返回上一级"><ArrowUpIcon /></button>
          {ancestors.map((item, index) => index > 0 && index < ancestors.length - 2 ?
            (index === 1 && <span key={item.id}>…</span>) :
            <button className="link" key={item.id} onClick={() => open(item.id)} onContextMenu={event => context(event, item)} title={item.name}>
              <span className="ellipsis">{item.name}</span><CaretRightIcon /></button>)}
          <b className="ellipsis" title={path} onContextMenu={event => context(event, current)}>{current.name}</b>
          {current.id && !current.virtual && <button className="icon space-folder" title="在文件资源管理器中打开当前目录"
            aria-label="在文件资源管理器中打开当前目录" onContextMenu={event => context(event, current)}
            onClick={() => explore(current.id)}><FolderOpenIcon /></button>}
          <small className="push">{count(folderCount)} 个文件夹</small>
        </nav>
        {entries.length ? <div className="space-browser">
          <div className="space-tiles" key={structure} aria-label="按占用比例显示，点击进入" onMouseLeave={() => setActive('')}>
            {tiles.map(tile => <button className={'space-tile' + (active === tile.id ? ' highlight' : '')} key={tile.id}
              onContextMenu={event => context(event, tile)} aria-haspopup="menu"
              onMouseEnter={() => setActive(tile.id)} onClick={() => !readOnly(tile) && open(tile.id)} title={describe(tile)} aria-label={describe(tile)}
              style={{ left: tile.x + '%', top: tile.y + '%', width: tile.width + '%', height: tile.height + '%', '--color': tile.color } as React.CSSProperties}>
              <span><b className="ellipsis">{tile.name}</b><strong>{formatSize(tile.size)}</strong>
                <small>{(tile.size / current.size * 100).toFixed(1)}% · {count(tile.count)} 个文件</small></span>
            </button>)}
            {!tiles.length && <small>本层文件大小合计为 0 B</small>}
          </div>
          <div className="space-list">
            <label className="search"><MagnifyingGlassIcon />
              <input aria-label="筛选本层目录" placeholder={others ? '搜索其他项' : '搜索本层目录'} value={query}
                onChange={e => { setQuery(e.target.value); setLimit(60); }} />
              {(query || others) && <button className="icon mini" aria-label="显示本层全部项目" onClick={() => { setOthers(false); setQuery(''); }}><XIcon /></button>}
            </label>
            <div className="space-rows" key={query + others} onMouseLeave={() => setActive('')}>
              {rows.slice(0, limit).map(item => <button key={item.id} className={'space-row' + (active === item.id ? ' highlight' : '')}
                onContextMenu={event => context(event, item)} aria-haspopup="menu"
                onMouseEnter={() => setActive(item.id)} onClick={() => !readOnly(item) && open(item.id)} title={describe(item)}>
                {item.id === 'own' ? <FilesIcon color={item.color} weight="fill" /> : <FolderIcon color={item.color} weight="fill" />}
                <span><span className="ellipsis">{item.name}</span>
                  <small>小文件 {formatSize(item.size - item.largeSize)}</small></span><b>{formatSize(item.size)}</b><CaretRightIcon />
              </button>)}
              {!rows.length && <p className="empty">{stop ? '当前预览中暂无匹配项' : '没有匹配项'}</p>}
              {rows.length > limit && <button className="link" onClick={() => setLimit(limit + 100)}>继续查看剩余 {count(rows.length - limit)} 项</button>}
            </div>
          </div>
        </div> : stop ? <Empty icon={<SquaresFourIcon />} title="正在读取目录" text="找到文件后，地图会按占用大小逐步展开。" /> :
          <Empty icon={<SquaresFourIcon />} title={session.cancelled ? '扫描已停止' : '没有可统计的文件'} text="可重新选择扫描范围。" />}
        {stop ? <footer className="table-footer row between">
          <div className="shrink">
            <b>已检查 {count(session.directories)} 个目录 · {count(session.visited)} 个文件</b>
            <small className="ellipsis" title={session.currentItem}>{session.currentItem || '正在准备扫描…'}</small>
          </div>
          <small className="space-hint">{folderCount > children.length ? '正在预览占用最大的目录' : '可点击文件夹查看占用'}<br />完成或停止后可查看清单</small>
        </footer> : <footer className="table-footer row between">
          <div>
            <b>{current.virtual ? '点击色块选择磁盘' : current.ownCount > inspectLimit ? '本层文件按每批 5 万个查看' :
              disk ? '点击色块进入文件夹' : current.count > inspectLimit ? '超过 5 万个文件，请进入子目录查看' :
                deep ? '查看清单可逐项勾选，包含子目录' : '查看本层文件，逐项核对后清理'}</b>
            <small>{session.cancelled ? '地图仅含已扫描部分，打开清单将重新读取所选范围' :
              (session.skipped > 0 ? '读取受限 ' + count(session.skipped) + ' 处 · ' : '') + '已跳过受保护路径和链接，统计值不代表可清理量'}</small>
          </div>
          <div className="row tight">
            {current.ownCount > 0 && <button className={deep ? 'secondary' : 'primary space-inspect'} onClick={() => inspect(false)}><FilesIcon />查看本层文件</button>}
            {deep && <button className="primary space-inspect" onClick={() => inspect(true)}><FilesIcon />查看文件清单</button>}
          </div>
        </footer>}
      </>}
    </section>
    {menu && !session.stale && <div className="space-menu" role="menu" aria-label={menu.target.name} ref={menuRef}>
      <small className="ellipsis" title={menu.target.name}>{menu.target.name}</small>
      {menu.target.id === 'others' && <button role="menuitem" onClick={() => { setMenu(undefined); open('others'); }}>
        <FilesIcon />在列表中查看这些项目</button>}
      {menu.target.omitted && <small>扫描完成或停止后可查看各目录</small>}
      {targetId && !(grouped && current.virtual) && <button className="space-open" role="menuitem" onClick={() => explore(targetId)}>
        <FolderOpenIcon />{grouped ? '打开当前目录' : '在文件资源管理器中打开'}</button>}
      {!grouped && targetId && <button className="space-analyze" role="menuitem" disabled={!!stop}
        title={stop ? '完成或停止扫描后可分析' : ownOnly ? '仅分析本层文件' : '分析该目录及其子目录'}
        onClick={() => { setMenu(undefined); analyze(targetId, ownOnly); }}><SparkleIcon />AI 分析可清理项</button>}
    </div>}
  </div>;
}
