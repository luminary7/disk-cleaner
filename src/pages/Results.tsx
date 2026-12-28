import { useDeferredValue, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowClockwiseIcon, ArrowDownIcon, ArrowLeftIcon, ArrowUpIcon, CaretRightIcon, CheckCircleIcon, ClockIcon,
  FileMagnifyingGlassIcon, FolderOpenIcon, InfoIcon, MagnifyingGlassIcon, SlidersHorizontalIcon,
  SparkleIcon, SquaresFourIcon, TrashSimpleIcon, XIcon,
} from '@phosphor-icons/react';
import { count, duration, formatSize, group, inspectLimit, levels, location, parentOf, safety, sum, time } from '../shared/utils';
import { Helper } from '../components/Cats';
import { Empty, FileGlyph, Risk } from '../components/UI';

export interface FileActions {
  detail: (item: ScanItem) => void;
  clean: (items: ScanItem[]) => void;
  analyze: (items: ScanItem[]) => void;
  locate: (item: ScanItem) => void;
}

export type Focus = { kind: string; directory?: string; level?: Safety; key: number };

type Order = 'size' | 'name' | 'mtimeMs';
type Filter = Safety | 'all';
const rowHeight = 62;
const orderNames = new Intl.Collator('zh-CN', { numeric: true, sensitivity: 'base' });
const formatter = new Intl.DateTimeFormat('zh-CN', { year: 'numeric', month: '2-digit', day: '2-digit' });

function FileTable({ rows, selectable, chosen, choose, toggleAll, actions, order, ascending, sort }: {
  rows: ScanItem[]; selectable: number; chosen: Set<string>; choose: (item: ScanItem, range: boolean) => void; toggleAll: () => void;
  actions: FileActions; order: Order; ascending: boolean; sort: (key: Order) => void;
}) {
  const list = useRef<HTMLDivElement>(null);
  const previousRows = useRef(rows);
  const checkAll = useRef<HTMLInputElement>(null);
  const [height, setHeight] = useState(480);
  const [scroll, setScroll] = useState(0);
  useEffect(() => {
    const el = list.current!;
    const observer = new ResizeObserver(() => setHeight(el.clientHeight));
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  useLayoutEffect(() => {
    // 切换页面会重新激活组件，只有筛选或排序改变了列表才回到顶部。
    if (previousRows.current !== rows) {
      previousRows.current = rows;
      list.current!.scrollTop = 0;
      setScroll(0);
    }
  }, [rows]);
  useEffect(() => { checkAll.current!.indeterminate = chosen.size > 0 && chosen.size < selectable; }, [chosen, selectable]);
  const start = Math.max(0, Math.floor(scroll / rowHeight) - 4);
  const end = Math.ceil((scroll + height) / rowHeight) + 4;
  function heading(field: Order, label: string) {
    const active = order === field;
    return <button className={'column ' + field} onClick={() => sort(field)} aria-pressed={active}>
      {label}{active && (ascending ? <ArrowUpIcon /> : <ArrowDownIcon />)}</button>;
  }
  return <div className="table" style={{ '--row-height': rowHeight + 'px' } as React.CSSProperties}>
    <div className="file-row table-head">
      <input ref={checkAll} type="checkbox" aria-label="全选当前筛选中可勾选的文件" disabled={!selectable}
        checked={!!selectable && chosen.size === selectable} onChange={toggleAll} />
      {heading('name', '文件名与路径')}{heading('size', '大小')}{heading('mtimeMs', '修改日期')}
      <span>清理建议</span><span className="row-end">操作</span>
    </div>
    <div ref={list} className="rows" role="list" aria-label="扫描文件" onScroll={e => setScroll(e.currentTarget.scrollTop)}>
      <div style={{ height: rows.length * rowHeight }}>
        <div style={{ transform: 'translateY(' + start * rowHeight + 'px)' }}>
          {rows.slice(start, end).map((item, offset) => {
            const level = safety(item);
            return <div key={item.id} role="listitem" aria-posinset={start + offset + 1} aria-setsize={rows.length}
              className={'file-row entry' + (chosen.has(item.id) ? ' chosen' : '')}>
              <input type="checkbox" aria-label={'选择 ' + item.name} checked={chosen.has(item.id)}
                disabled={level === 'keep'} title="按住 Shift 可连续选择" onChange={e => choose(item, (e.nativeEvent as MouseEvent).shiftKey)} />
              <button className="identity" title={item.path} onClick={() => actions.detail(item)}>
                <FileGlyph file={item} />
                <span className="file-label">
                  <b className="ellipsis">{item.name}</b>
                  <small className="ellipsis">
                    {item.category !== 'large-file' && <span className="source">{item.description} · </span>}{item.path}
                  </small>
                </span>
              </button>
              <strong className="size">{formatSize(item.size)}</strong>
              <span className="mtimeMs">{item.mtimeMs > 0 ? formatter.format(item.mtimeMs) : '未知'}</span>
              <div className="row tight"><Risk level={level} />
                {item.ai && <button className="link" title={item.ai.reason} aria-label="查看 AI 意见"
                  onClick={() => actions.detail(item)}><SparkleIcon weight="fill" /></button>}</div>
              <div className="row row-end tight">
                <button className="icon" title="打开所在文件夹" aria-label={'定位 ' + item.name}
                  onClick={() => actions.locate(item)}><FolderOpenIcon /></button>
                <button className="icon" title="查看详情" aria-label={'查看 ' + item.name}
                  onClick={() => actions.detail(item)}><CaretRightIcon /></button>
              </div>
            </div>;
          })}
        </div>
      </div>
    </div>
  </div>;
}

export function Results({ session, scope, actions, focus, onRescan, onMap, onBatch }: {
  session: Session; scope: () => void; actions: FileActions; focus?: Focus; onRescan?: () => void; onMap?: () => void;
  onBatch?: (offset: number) => void;
}) {
  const { items, mode, options, offset = 0 } = session;
  const inspect = mode === 'inspect';
  const large = mode !== 'quick';
  const [kind, setKind] = useState(focus?.kind || '');
  const [directory, setDirectory] = useState(focus?.directory);
  const lastPicked = useRef<string | null>(null);
  const [filter, setFilter] = useState<Filter>(() => focus?.level ?? (!focus && !session.cancelled && items.some(f => safety(f) === 'safe') ? 'safe' : 'all'));
  const [age, setAge] = useState(0);
  const [query, setQuery] = useState('');
  const search = useDeferredValue(query.trim().toLowerCase());
  const [selected, setSelected] = useState<Set<string>>(() => new Set(
    !focus && filter === 'safe' ? items.filter(f => safety(f) === 'safe').map(f => f.id) : []));
  const [order, setOrder] = useState<Order>('size');
  const [ascending, setAscending] = useState(false);
  const searchBox = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const focus = (e: KeyboardEvent) => {
      if (e.ctrlKey && e.key === 'f' && !document.querySelector('dialog[open]')) {
        e.preventDefault();
        searchBox.current?.select();
      }
    };
    window.addEventListener('keydown', focus);
    return () => window.removeEventListener('keydown', focus);
  }, []);

  const { kinds, sources } = useMemo(() => {
    const types = new Set<string>();
    const sizes = new Map<string, number>();
    for (const item of items) {
      types.add(group(item));
      if (!large) sizes.set(item.description, (sizes.get(item.description) || 0) + item.size);
    }
    return { kinds: [...types].sort(), sources: [...sizes].sort((a, b) => b[1] - a[1]) };
  }, [items, large]);
  const summary = useMemo(() => {
    const counts = { safe: 0, caution: 0, keep: 0, all: 0 };
    const sizes = { ...counts };
    const cutoff = session.time - age * 86400000;
    const matches = items.filter(f =>
      (!age || (f.mtimeMs > 0 && f.mtimeMs < cutoff)) &&
      (!directory || parentOf(f) === directory) && (!kind || group(f) === kind || f.description === kind) &&
      (!search || f.path.toLowerCase().includes(search) || f.description.toLowerCase().includes(search)));
    for (const f of matches) {
      const level = safety(f);
      counts[level]++;
      sizes[level] += f.size;
      sizes.all += f.size;
    }
    counts.all = matches.length;
    return { counts, sizes, matches };
  }, [items, kind, directory, search, age, session.time]);

  const rows = useMemo(() => {
    const result = summary.matches.filter(f => filter === 'all' || safety(f) === filter);
    return result.sort((a, b) => (ascending ? 1 : -1) * (order === 'name'
      ? orderNames.compare(a.name, b.name) : a[order] - b[order]));
  }, [summary, filter, order, ascending]);
  const picked = useMemo(() => rows.filter(f => selected.has(f.id) && safety(f) !== 'keep'), [rows, selected]);
  const chosen = useMemo(() => new Set(picked.map(f => f.id)), [picked]);
  const available = useMemo(() => rows.filter(f => safety(f) !== 'keep'), [rows]);
  const aiCandidates = large ? (picked.length ? picked : rows).filter(f => !f.ai).slice(0, picked.length ? 20 : 10) : [];
  const previousCount = useRef(items.length);
  // 回收成功后，确认窗口中主动跳过的文件也不应保持勾选。
  useEffect(() => {
    if (items.length < previousCount.current) setSelected(new Set());
    else if (picked.length !== selected.size) setSelected(chosen);
    previousCount.current = items.length;
  }, [items.length, picked, selected, chosen]);

  function reset(next: Filter, nextKind = kind) {
    setFilter(next);
    setKind(nextKind);
    lastPicked.current = null;
    setSelected(new Set());
  }
  function choose(item: ScanItem, range: boolean) {
    const next = new Set(chosen);
    const from = range ? available.findIndex(f => f.id === lastPicked.current) : -1;
    if (from >= 0) {
      const to = available.indexOf(item);
      for (const f of available.slice(Math.min(from, to), Math.max(from, to) + 1)) next.add(f.id);
    } else if (!next.delete(item.id)) next.add(item.id);
    lastPicked.current = item.id;
    setSelected(next);
  }
  function sort(field: Order) {
    lastPicked.current = null;
    setAscending(order === field ? !ascending : field === 'name');
    setOrder(field);
  }
  return <div className="results">
    <header className="row between page-header">
      <div className="result-title row">
        <Helper job={inspect ? 'overview' : mode} />
        <div className="shrink">
          <h1>{inspect ? '文件夹清单' : large ? '大文件分析' : '垃圾清理'}</h1>
          <p className="ellipsis" title={location(options)}>
            {session.cancelled && <strong className="warning">部分结果 · </strong>}
            {session.reused > 0 && '增量 · '}{inspect && (options.deep ? '含子目录 · ' : '仅本层 · ')}{location(options)}
            {mode === 'large' && ' · ≥ ' + formatSize(options.minMB * 1048576)} · {time(session.time)} · {duration(session.elapsedMs)}
          </p>
        </div>
      </div>
      <div className="row">
        {inspect ? <button className="glass-button space-back" onClick={scope}><ArrowLeftIcon />返回地图</button> :
          <button className="glass-button" onClick={scope}><SlidersHorizontalIcon />扫描范围</button>}
        {onRescan && <button className="primary" onClick={onRescan} title={inspect ? '重新读取该文件夹' : '两分钟内优先刷新变动目录，完整重扫可从扫描范围开始'}><ArrowClockwiseIcon />刷新结果</button>}
      </div>
    </header>

    <section className="file-panel glass">
      <div className="summary row between">
        <div className="shrink">
          <div className="row baseline"><h2>{formatSize(summary.sizes[filter])}</h2><span>共 {count(rows.length)} 个文件</span></div>
          <div className="row tight">
            <span>{session.reused > 0 ? '已覆盖' : '已检查'} {count(session.visited)} 个文件{session.skipped > 0 ? ' · 跳过 ' + count(session.skipped) + ' 处' : ''}</span>
            <button title="扫描详情" aria-label="扫描详情" className="icon mini" popoverTarget={'stats-' + mode}><InfoIcon /></button>
            <div className="popover" id={'stats-' + mode} popover="auto">
              <b>{session.engine === 'native' ? 'Windows 原生扫描' : '兼容扫描'}</b>
              <p>覆盖 {count(session.directories)} 个目录，{count(session.visited)} 个文件。{session.reused > 0 && `其中 ${count(session.reused)} 个目录复用了两分钟内的索引。`}{session.skipped > 0 && '有 ' + count(session.skipped) + ' 处无权限、路径变化或读取受限。'}</p>
              <p>{inspect ? (options.deep ? '本层及各级子目录。' : '仅当前层。') : large ? (options.deep || options.folder ? '已启用深度扫描。' : '扫描磁盘前 7 层目录。') : '只扫描已知的临时文件和缓存位置。'}受保护路径和链接会跳过。</p>
            </div>
          </div>
        </div>
        <div className="row tight">
          <label className="search">
            <MagnifyingGlassIcon /><input ref={searchBox} value={query} placeholder="搜索文件或路径" aria-label="搜索名称或路径" title="可搜索文件名、完整路径或应用名，例如微信"
              onChange={e => { setQuery(e.target.value); lastPicked.current = null; setSelected(new Set()); }} />
            {query ? <button className="icon mini" aria-label="清空搜索" onClick={() => { setQuery(''); lastPicked.current = null; setSelected(new Set()); }}><XIcon /></button>
              : <kbd>Ctrl F</kbd>}
          </label>
          <select value={kind} title={kind || undefined} aria-label={large ? '筛选文件类型' : '筛选类型或来源'} onChange={e => reset('all', e.target.value)}>
            <option value="">{large ? '全部类型' : '类型与来源'}</option>
            <optgroup label="文件类型">{kinds.map(kind => <option key={kind}>{kind}</option>)}</optgroup>
            {!!sources.length && <optgroup label="来源 · 本次扫描总大小">
              {sources.map(([name, bytes]) => <option key={name} value={name}>{name} · {formatSize(bytes)}</option>)}
            </optgroup>}
          </select>
        </div>
      </div>
      {(!!offset || session.hasMore) && <div className="row file-batches">
        <b>第 {offset / inspectLimit + 1} 批</b>
        <small>{onBatch ? '筛选和勾选仅限本批。目录有变动时请刷新地图。' : '文件已变动，请返回地图重新统计。'}</small>
        <button className="link push batch-prev" disabled={!onBatch || !offset} onClick={() => onBatch?.(offset - inspectLimit)}>上一批</button>
        <button className="link batch-next" disabled={!onBatch || !session.hasMore} onClick={() => onBatch?.(offset + inspectLimit)}>下一批</button>
      </div>}
      {directory && <button className="folder-filter" title={directory} onClick={() => { setDirectory(undefined); reset('all', ''); }}>
        <FolderOpenIcon /><span className="ellipsis">{directory}</span><XIcon /></button>}
      <nav className="filters row" aria-label="按清理建议筛选">
        {(['all', 'safe', 'caution', 'keep'] as Filter[]).map(key => large && key === 'safe' ? null :
          <button key={key} aria-pressed={filter === key} onClick={() => reset(key)}>
            {key === 'all' ? '全部' : levels[key]}<span>{count(summary.counts[key])}</span>
            <small>{formatSize(summary.sizes[key])}</small></button>)}
        {large && <label className={'age-filter row tight push' + (age ? ' active' : '')}>
          <ClockIcon /><select aria-label="按最后修改时间筛选" value={age}
            onChange={e => { setAge(Number(e.target.value)); reset(filter); }}>
            <option value="0">不限修改时间</option>
            <option value="30">30 天未修改</option>
            <option value="90">90 天未修改</option>
            <option value="180">半年未修改</option>
            <option value="365">一年未修改</option>
          </select>
        </label>}
      </nav>
      {rows.length ? <FileTable rows={rows} selectable={available.length} chosen={chosen} choose={choose} actions={actions}
        toggleAll={() => { lastPicked.current = null; setSelected(new Set(chosen.size === available.length ? [] : available.map(f => f.id))); }}
        order={order} ascending={ascending} sort={sort} />
        : <Empty icon={items.length ? <FileMagnifyingGlassIcon /> : <CheckCircleIcon />}
          title={items.length ? '这个筛选条件下没有文件' : session.cancelled ? '扫描已停止' : '没有找到符合条件的文件'}
          text={!items.length && mode === 'large' ? '换个目录或调整大小阈值，再看看。' : undefined}>
          {summary.counts.all > 0 ? <button className="link" onClick={() => reset('all')}>查看全部匹配项</button>
            : items.length ? <button className="link" onClick={() => { setQuery(''); setAge(0); setDirectory(undefined); reset('all', ''); }}>查看全部文件</button>
            : <button className="link" onClick={scope}>{inspect ? '返回地图' : '更改范围'}</button>}</Empty>}
      <footer className="row between table-footer">
        <div className="shrink">
          <b>已选 {count(picked.length)} 项 · {formatSize(sum(picked))}</b>
          {onMap && !picked.length ? <button className="link" onClick={onMap} title="扫描同一范围内包括小文件在内的各级目录">
            <SquaresFourIcon />按文件夹统计，包含小文件</button> :
            <small>{picked.some(f => safety(f) === 'caution') ? '含需确认的文件，请仔细核对' : large ? '文件不会自动勾选' : '仅默认勾选可清理项'}</small>}
        </div>
        <div className="row tight">
          {large && <button className="secondary" disabled={!aiCandidates.length} title="按当前排序选择尚未分析的文件"
            onClick={() => actions.analyze(aiCandidates)}><SparkleIcon />AI 分析{aiCandidates.length ? ' ' + aiCandidates.length + ' 项' : ''}</button>}
          <button className="primary" disabled={!picked.length || search !== query.trim().toLowerCase()}
            onClick={() => actions.clean(picked)}><TrashSimpleIcon />移至回收站</button>
        </div>
      </footer>
    </section>
  </div>;
}
