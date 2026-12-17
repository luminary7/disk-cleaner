import { useMemo, useState } from 'react';
import { CaretRightIcon, ChartDonutIcon, FolderIcon, ScanIcon } from '@phosphor-icons/react';
import { count, formatSize, group, levels, location, parentOf, safety, sum, time } from '../shared/utils';
import { Helper } from '../components/Cats';
import { Empty, FileGlyph, Risk } from '../components/UI';

const colors = ['var(--chart-main)', 'var(--chart-next)', '#ff9e51', '#ab8ff4', '#62aff8', '#ed799a',
  '#748cac', '#d2ad51', '#7e8ce8', '#498477', '#b592c4'];

export default function SpaceOverview({ sessions, start, show, detail }: {
  sessions: Partial<Record<Mode, Session>>; start: (mode: Mode) => void; show: (mode: Mode, kind: string, directory?: string, level?: Safety) => void;
  detail: (item: ScanItem) => void;
}) {
  const [mode, setMode] = useState<Mode>((sessions.large?.time || 0) > (sessions.quick?.time || 0) ? 'large' : 'quick');
  const [byRisk, setByRisk] = useState(false);
  const [active, setActive] = useState('');
  const session = sessions[mode];
  const { chart, top, total, folders } = useMemo(() => {
    const rows = session?.items || [];
    const groups = new Map<string, ScanItem[]>();
    const locations = new Map<string, { size: number; count: number }>();
    for (const file of rows) {
      const kind = byRisk ? safety(file) : group(file);
      if (!groups.has(kind)) groups.set(kind, []);
      groups.get(kind)!.push(file);
      const dir = parentOf(file);
      const stats = locations.get(dir) || { size: 0, count: 0 };
      stats.size += file.size;
      stats.count++;
      locations.set(dir, stats);
    }
    const total = sum(rows);
    const chart = Array.from(groups, ([name, files]) => ({ name, size: sum(files), count: files.length }))
      .sort((a, b) => b.size - a.size);
    const folders = [...locations].sort((a, b) => b[1].size - a[1].size).slice(0, 6);
    return { chart, total, folders, top: [...rows].sort((a, b) => b.size - a.size).slice(0, 10) };
  }, [session, byRisk]);
  const highlighted = chart.find(item => item.name === active);
  let offset = 0;
  const slices = chart.map((item, i) => {
    const start = offset;
    const percent = item.size / total * 100;
    offset += percent;
    const level = byRisk ? item.name as Safety : undefined;
    const color = level ? { safe: '#15b49a', caution: '#f59b38', keep: '#788faa' }[level] : colors[i % colors.length];
    const label = level ? levels[level] : item.name;
    return { ...item, percent, start, label, color, open: () => show(mode, byRisk ? '' : item.name, undefined, level) };
  });
  return <div className="stack">
    <div className="row between page-header">
      <div className="row">
        <Helper job="overview" />
        <div className="shrink"><h1>空间概览</h1>
          <p>{session ? time(session.time) + ' · ' + location(session.options) +
            (session.cancelled ? ' · 部分扫描结果' : ' · 仅统计扫描结果') : '查看扫描结果中占空间最多的文件。'}</p>
        </div>
      </div>
      <div className="segments">
        <button aria-pressed={mode === 'quick'} onClick={() => setMode('quick')}>垃圾文件</button>
        <button aria-pressed={mode === 'large'} onClick={() => setMode('large')}>大文件</button>
      </div>
    </div>
    {!chart.length ? <div className="glass panel">
      <Empty icon={<ChartDonutIcon weight="duotone" />} title={session ? '没有待分析的文件' : '先扫描，再看谁最占地方'}
        text="扫描后可查看各类文件的占比和最大的 10 个文件。">
        <button className="primary" onClick={() => start(mode)}><ScanIcon />{mode === 'quick' ? '快速扫描' : '查找大文件'}</button>
      </Empty></div> : <>
      <section className="glass panel">
        <div className="row between">
          <h2>空间分布</h2>
          <div className="segments">
            <button aria-pressed={!byRisk} onClick={() => setByRisk(false)}>文件类型</button>
            <button aria-pressed={byRisk} onClick={() => setByRisk(true)}>清理建议</button>
          </div>
        </div>
        <div className="distribution" onMouseLeave={() => setActive('')}>
          <div className="donut">
            <svg viewBox="0 0 120 120" aria-hidden="true">
              {slices.map(item => {
                const size = slices.length === 1 ? 100 : item.percent - Math.min(.48, item.percent / 5);
                return <circle key={item.name} cx="60" cy="60" r="49" pathLength="100" fill="none"
                  stroke={item.color} strokeDasharray={size + ' ' + (100 - size)} strokeDashoffset={-item.start}
                  className={item.name === active ? 'highlight' : highlighted ? 'dim' : ''}
                  onMouseEnter={() => setActive(item.name)} onClick={item.open} />;
              })}
            </svg>
            <small>{slices.find(item => item.name === active)?.label || '扫描结果'}</small>
            <b>{formatSize(highlighted?.size ?? total)}</b>
            <small>{count(highlighted?.count ?? session!.items.length)} 个文件</small>
          </div>
          <div className="legend">
            {slices.map(item => <button key={item.name} onClick={item.open} className={active === item.name ? 'highlight' : ''}
              onMouseEnter={() => setActive(item.name)} onFocus={() => setActive(item.name)} onBlur={() => setActive('')}>
              <i style={{ backgroundColor: item.color }} /><b>{item.label}</b><span>{count(item.count)} 项</span>
              <span>{item.percent.toFixed(1)}%</span><strong>{formatSize(item.size)}</strong><CaretRightIcon />
            </button>)}
          </div>
        </div>
      </section>
      <section className="glass panel">
        <h2>哪些文件夹最占空间？</h2>
        <p>按文件所在位置汇总当前结果，不包含子目录。点击查看文件。</p>
        {folders.map(([dir, stats]) => <button key={dir} className="row top-file folder-row" onClick={() => show(mode, '', dir)}>
          <FolderIcon weight="duotone" />
          <div className="folder-name" title={dir}>
            <b className="ellipsis">{dir.slice(0, -1).split('\\').pop()}</b><small className="ellipsis">{dir}</small>
          </div>
          <div className="usage-track" title={(stats.size / total * 100).toFixed(1) + '%'}>
            <i style={{ width: stats.size / total * 100 + '%' }} />
          </div>
          <small>{count(stats.count)} 项</small><strong>{formatSize(stats.size)}</strong><CaretRightIcon />
        </button>)}
      </section>
      <section className="glass panel">
        <div className="row between"><h2>占用空间前 {top.length} 名</h2>
          <button className="link" onClick={() => show(mode, '')}>全部文件<CaretRightIcon /></button></div>
        {top.map((item, i) => <button className="row top-file" key={item.id} onClick={() => detail(item)}>
          <span>{i + 1}</span><FileGlyph file={item} /><b className="ellipsis">{item.name}</b>
          <Risk level={safety(item)} /><strong>{formatSize(item.size)}</strong><CaretRightIcon /></button>)}
      </section>
    </>}
  </div>;
}
