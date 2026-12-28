import { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeftIcon, CaretDownIcon, FolderOpenIcon, LockKeyIcon, ShieldCheckIcon, SparkleIcon, TrashSimpleIcon,
} from '@phosphor-icons/react';
import { Empty, Risk } from '../components/UI';
import { count, formatSize, safety, sum } from '../shared/utils';
import type { FileActions } from './Results';

function date(ms: number) {
  return ms > 0 ? new Date(ms).toLocaleDateString('zh-CN') : '时间未知';
}

function SuggestedGroup({ group, chosen, toggle, locate }: {
  group: CleanupGroup; chosen: Set<string>; toggle: (files: ScanItem[]) => void; locate: FileActions['locate'];
}) {
  const [expanded, expand] = useState(false);
  const [limit, show] = useState(30);
  const items = group.items || [];
  const selected = items.reduce((n, f) => n + Number(chosen.has(f.id)), 0);
  return <section className={'review-group' + (selected ? ' chosen' : '')}>
    <div className="row">
      <input type="checkbox" aria-label={'选择整组 ' + group.kind} checked={!!selected && selected === items.length}
        ref={el => { if (el) el.indeterminate = !!selected && selected < items.length; }}
        onChange={() => toggle(items)} />
      <button className="review-expand grow shrink" onClick={() => expand(!expanded)} aria-expanded={expanded}>
        <span className="grow shrink">
          <b>{group.kind}</b><small className="ellipsis" title={group.path}>{group.path}</small>
        </span>
        <span className="review-bytes"><b>{formatSize(group.size)}</b>
          <small>{selected ? '已选 ' + count(selected) + ' / ' : ''}{count(group.count)} 项</small></span>
        <CaretDownIcon />
      </button>
    </div>
    <p>{group.reason}</p>
    {expanded && <div className="review-files">
      {items.slice(0, limit).map(file => <div className="review-file row" key={file.id}>
        <input type="checkbox" aria-label={'选择 ' + file.name} checked={chosen.has(file.id)} onChange={() => toggle([file])} />
        <span className="grow ellipsis" title={file.path}>{file.name}</span>
        <small>{date(file.mtimeMs)}</small><b>{formatSize(file.size)}</b><Risk level={safety(file)} />
        <button className="icon" title="在文件资源管理器中定位" aria-label={'定位 ' + file.name} onClick={() => locate(file)}><FolderOpenIcon /></button>
      </div>)}
      {items.length > limit && <button className="link" onClick={() => show(limit + 100)}>继续查看（剩余 {count(items.length - limit)} 项）</button>}
    </div>}
  </section>;
}

export default function SpaceAdvice({ review, service, actions, submit, back }: {
  review: CleanupReview; service: string; actions: FileActions; submit: (ids: string[]) => void; back: () => void;
}) {
  const { groups, folder, ownOnly, visited, partial, skipped } = review;
  const [excluded, setExcluded] = useState<Set<string>>(() => new Set());
  const [chosen, setChosen] = useState<Set<string>>(() => new Set());
  useEffect(() => { setChosen(new Set()); }, [groups]);
  const ready = groups[0]?.recommend !== undefined;
  const send = groups.filter(g => !excluded.has(g.id));
  const suggested = groups.filter(g => g.recommend);
  const retained = groups.filter(g => !g.recommend);
  const picked = useMemo(() => groups.flatMap(g =>
    g.recommend ? g.items?.filter(file => chosen.has(file.id) && safety(file) !== 'keep') || [] : []
  ), [groups, chosen]);
  function toggle(files: ScanItem[]) {
    const next = new Set(chosen);
    const remove = files.every(file => next.has(file.id));
    for (const f of files) {
      if (remove) next.delete(f.id);
      else if (safety(f) !== 'keep') next.add(f.id);
    }
    setChosen(next);
  }
  return <div className="results cleanup-review">
    <header className="row between page-header">
      <div className="result-title row">
        <div className="shrink"><h1>{ready ? 'AI 清理建议' : '确认 AI 分析范围'}</h1>
          <p className="review-scope ellipsis" title={folder}>{ownOnly ? '仅本层' : '含子目录'} · {folder}</p></div>
      </div>
      <button className="glass-button review-back" onClick={back}><ArrowLeftIcon />返回地图</button>
    </header>
    <section className="glass file-panel">
      <div className="review-summary">
        <div className="row between">
          <h2 className="row tight"><SparkleIcon weight="fill" />{ready ? '建议核对 ' + count(suggested.length) + ' 组 · ' +
            formatSize(suggested.reduce((total, group) => total + group.size, 0)) :
            '本地筛出 ' + count(groups.length) + ' 组'}</h2>
          <small>{partial && <strong className="warning">部分范围 · </strong>}已检查 {count(visited)} 个文件{skipped > 0 && ' · 跳过 ' + count(skipped) + ' 处'}</small>
        </div>
        {ready ? <p>AI 根据分组摘要给出理由。展开可逐个查看，勾选整组会包含组内所有文件。</p> :
          <p>优先检查缓存、临时文件、日志和安装包等。整盘或超大目录最多复查 20 个位置，最多从 5 万个文件中选取 20 组。</p>}
      </div>
      {!groups.length ? <Empty icon={<ShieldCheckIcon />} title="没有适合提交的候选项"
        text="没有找到匹配类型，或文件已受保护。未向 AI 发送任何信息。" /> :
      <div className="review-list" key={String(ready)}>
        {!ready ? groups.map(group => <div className={'row review-preview' + (excluded.has(group.id) ? ' excluded' : '')} key={group.id}>
          <div className="grow shrink">
            <b>{group.kind}</b><small className="review-path">{group.path}</small>
          </div>
          <div className="review-bytes"><b>{formatSize(group.size)} · {count(group.count)} 项</b>
            <small>最近修改 {date(group.newest)}</small></div>
          <button className="link review-exclude" onClick={() => {
            const next = new Set(excluded);
            if (!next.delete(group.id)) next.add(group.id);
            setExcluded(next);
          }}>{excluded.has(group.id) ? '重新加入' : '本次不发'}</button>
        </div>) : <>
          {suggested.map(group => <SuggestedGroup key={group.id} group={group} chosen={chosen} toggle={toggle} locate={actions.locate} />)}
          {!suggested.length && <p className="review-none">这次没有建议清理的分组。可以查看下方的保留理由。</p>}
          {!!retained.length && <div className="review-retain">
            <h3 className="row tight"><LockKeyIcon />建议保留 · {count(retained.length)} 组</h3>
            {retained.map(g => <section key={g.id}>
              <div className="row between"><b>{g.kind}</b><span>{count(g.count)} 项 · {formatSize(g.size)}</span></div>
              <small className="review-path">{g.path}</small><p>{g.reason}</p>
            </section>)}
          </div>}
        </>}
      </div>}
      {!!groups.length && <footer className="table-footer row between">
        {ready ? <>
          <div><b>已选 {count(picked.length)} 项 · {formatSize(sum(picked))}</b>
            <small>保留本地保护等级，回收前仍需确认</small></div>
          <button className="primary review-clean" disabled={!picked.length} onClick={() => actions.clean(picked)}>
            <TrashSimpleIcon />移至回收站</button>
        </> : <>
          <div className="shrink">
            <b className="ellipsis">{service ? '确认后发送至 ' + service : '尚未启用 AI，配置后可回到此页'}</b>
            <small>仅发送目录路径、类别、数量、大小和最近修改时间。标准用户目录名会隐藏，其他路径可能含隐私。不会发送文件名或内容，服务可能收费。</small>
          </div>
          <button className="primary review-submit" disabled={!send.length} onClick={() => submit(send.map(g => g.id))}>
            <SparkleIcon />{service ? '分析 ' + count(send.length) + ' 组' : '去配置 AI'}</button>
        </>}
      </footer>}
    </section>
  </div>;
}
