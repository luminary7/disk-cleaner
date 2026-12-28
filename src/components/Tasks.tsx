import { useEffect, useState } from 'react';
import {
  ArrowCounterClockwiseIcon, CheckCircleIcon, CopyIcon, FolderOpenIcon,
  LockKeyIcon, SparkleIcon, TrashSimpleIcon, WarningCircleIcon,
} from '@phosphor-icons/react';
import { api, count, errorText, formatSize, group, safety, sum } from '../shared/utils';
import { Dialog, FileGlyph, Risk } from './UI';
import { Helper } from './Cats';

export type Work = 'scan' | 'clean' | 'restore' | 'ai';

export function Progress({ task, scanning, cleaning, cancel }: {
  task: Work; scanning?: ScanProgress; cleaning?: CleanProgress; cancel: () => void;
}) {
  const [stopping, setStopping] = useState(false);
  const title = { scan: '正在扫描', clean: '正在移至回收站', restore: '正在从回收站还原', ai: 'AI 正在分析文件' }[task];
  const value = task === 'clean' && cleaning?.total ? cleaning.current / cleaning.total : undefined;
  return <Dialog title={stopping ? '正在停止' : title}>
    <div className="progress stack">
      <div className="row">
        {task === 'scan' ? <span className="scan-art"><Helper job={scanning?.mode === 'space' ? 'overview' : scanning?.mode === 'quick' ? 'quick' : 'large'} /></span> :
          <span className="tile pulse">{task === 'ai' ? <SparkleIcon /> :
            task === 'clean' ? <TrashSimpleIcon /> : <ArrowCounterClockwiseIcon />}</span>}
        <div className="shrink" aria-live="polite">
          {task === 'scan' && <><h3>{scanning?.reused ? '已覆盖' : '已检查'} {count(scanning?.visited || 0)} 个文件</h3>
            <p>{scanning?.mode === 'space' ? '已统计 ' + count(scanning.directories) + ' 个目录' :
              '找到 ' + count(scanning?.matches || 0) + ' 项'}，共 {formatSize(scanning?.totalSize || 0)}</p></>}
          {task === 'clean' && <><h3>{cleaning ? cleaning.current + ' / ' + cleaning.total : '正在复核文件'}</h3>
            <p className="ellipsis">{cleaning?.currentItem}</p></>}
          {task === 'restore' && <p>正在核对原始位置和文件大小，请稍候。</p>}
          {task === 'ai' && <p>仅读取元数据，不上传文件内容。</p>}
        </div>
      </div>
      <div className={'meter' + (value == null ? ' indeterminate' : '')}><div style={{ width: value == null ? '32%' : value * 100 + '%' }} /></div>
      {task === 'scan' && <>
        <p className="ellipsis">{scanning?.currentItem || '正在读取磁盘目录…'}</p>
        {scanning?.recent.map(item => <div key={item.id} className="row between"><span className="ellipsis">{item.name}</span><b>{formatSize(item.size)}</b></div>)}
      </>}
      {task !== 'restore' && <div className="row between">
        <small>{task === 'clean' ? '停止后将尝试还原本次已回收项' : task === 'ai' ? '已发送的信息无法撤回' : '停止后可查看已找到的文件'}</small>
        <button className="secondary" disabled={stopping} onClick={() => { setStopping(true); cancel(); }}>
          {task === 'clean' ? '停止并还原' : task === 'ai' ? '停止分析' : '停止扫描'}</button>
      </div>}
    </div>
  </Dialog>;
}

function Preview({ items, skip }: { items: ScanItem[]; skip?: (id: string) => void }) {
  const [limit, setLimit] = useState(20);
  return <div className="preview">
    {items.slice(0, limit).map(file => <div key={file.id} className="row">
      <Risk level={safety(file)} /><div className="shrink"><b>{file.name}</b><small>{file.path}</small></div>
      <b className="push">{formatSize(file.size)}</b>
      {skip && <button className="skip" aria-label={'本次跳过 ' + file.name} onClick={() => skip(file.id)}>跳过</button>}
    </div>)}
    {items.length > limit && <button className="link" onClick={() => setLimit(limit + 100)}>继续查看（剩余 {count(items.length - limit)} 项）</button>}
  </div>;
}

export function Confirm({ items: original, type, close, submit, useRestorePoint, configured }: {
  items: ScanItem[]; type: 'clean' | 'ai'; close: () => void; submit: (items: ScanItem[]) => void; useRestorePoint: boolean; configured: boolean;
}) {
  const ai = type === 'ai';
  const [items, setItems] = useState(original);
  function revise(next: ScanItem[]) {
    setItems(next);
    setAccepted(false);
  }
  const caution = items.filter(item => safety(item) === 'caution');
  const [accepted, setAccepted] = useState(false);
  const review = !ai && caution.length > 0;
  return <Dialog wide title={ai ? '确认 AI 分析' : '移至回收站？'} onClose={close} footer={<>
    {review && <label className="row accept"><input type="checkbox" checked={accepted} onChange={e => setAccepted(e.target.checked)} />
      我已检查这些文件，确认不再需要</label>}
    <button className="secondary" autoFocus onClick={close}>取消</button>
    <button className={ai ? 'primary' : 'danger'} disabled={!items.length || (review && !accepted)} onClick={() => submit(items)}>
      {ai ? <><SparkleIcon />{configured ? '开始分析' : '去配置 AI'}</> : <><TrashSimpleIcon />确认移入 {count(items.length)} 项</>}</button></>}>
    <div className="stack">
      <h3>{count(items.length)} 个文件，共 {formatSize(sum(items))}</h3>
      {ai ? <p>{configured ? '将向当前 AI 服务发送文件名、路径、大小、修改时间和本地评级。标准用户目录名会被遮盖，其他路径可能含隐私信息。不会上传文件内容，可能产生 API 费用。' :
        '还没有启用 AI。请先配置服务，再返回文件列表发起分析。'}</p> :
        <p>请先关闭正在使用这些文件的程序。移入回收站后仍会占用磁盘空间，清空回收站后才会释放。</p>}
      {review && <div className="notice warning"><WarningCircleIcon weight="fill" />
        <span>{count(caution.length)} 项可能包含个人数据，请逐项确认。{useRestorePoint && '将尝试创建系统还原点，失败仍会继续回收。'}</span></div>}
      {!ai && original.length > 1 && <div className="row review-options">
        <small>{items.length === original.length ? '有拿不准的文件？点「跳过」可从本次清理中移出。' : '已跳过 ' + count(original.length - items.length) + ' 项'}</small>
        {items.length < original.length && <button className="link" onClick={() => revise(original)}>全部加回</button>}
        {review && caution.length < items.length && <button className="link" onClick={() => revise(items.filter(f => safety(f) === 'safe'))}>只留可清理项</button>}
      </div>}
      <Preview items={review ? [...caution, ...items.filter(f => safety(f) !== 'caution')] : items}
        skip={!ai && original.length > 1 ? id => revise(items.filter(f => f.id !== id)) : undefined} />
    </div>
  </Dialog>;
}

export function Completed({ result, close, restore }: { result: CleanResult; close: () => void; restore: () => void }) {
  const moved = result.paths.length;
  const undone = result.rollback;
  return <Dialog title={result.cancelled ? '清理已停止' : moved ? '清理完成' : '没有文件移入回收站'} onClose={close}
    footer={<>{!!moved && !undone && <button className="secondary" onClick={restore}><ArrowCounterClockwiseIcon />撤销本次清理</button>}
      <button className="primary" onClick={close}>完成</button></>}>
    <div className="stack">
      <div className="row"><span className="tile">{result.failed.length || undone?.failed ? <WarningCircleIcon /> : <CheckCircleIcon />}</span>
        <div><h3>{undone ? '已还原 ' + count(undone.restored) + ' 项' : '已回收 ' + count(moved) + ' 项 · ' + formatSize(result.bytes)}</h3>
          <p>{undone ? (undone.failed ? undone.failed + ' 项未确认还原，请检查回收站。' : '请重新扫描以更新列表。') : '清空回收站后才会释放空间。'}</p></div></div>
      {result.restorePoint && <small>{result.restorePoint.message}</small>}
      {!!result.failed.length && <details><summary>{count(result.failed.length)} 项未清理，查看原因</summary>
        <div className="preview">{result.failed.slice(0, 100).map((f, idx) => <p key={idx}>{f.name} · {f.error}</p>)}</div></details>}
      <button className="link" onClick={() => api.openRecycleBin()}><TrashSimpleIcon />打开回收站</button>
    </div>
  </Dialog>;
}

export function Detail({ item, close, locate, analyze, clean }: {
  item: ScanItem; close: () => void; locate: () => void; analyze: () => void; clean: () => void;
}) {
  const [copied, setCopied] = useState('');
  const [details, setDetails] = useState<FileDetails>();
  useEffect(() => {
    let active = true;
    api.getDetails(item.id).then(data => { if (active) setDetails(data); })
      .catch(() => { if (active) setDetails({ reason: '无法核实文件信息', changed: true }); });
    return () => { active = false; };
  }, [item.id]);
  const level = safety(item);
  return <Dialog title="文件详情" onClose={close} footer={<>
    <button className="secondary" onClick={locate}><FolderOpenIcon />定位文件</button>
    {!item.ai && <button className="secondary" onClick={analyze}><SparkleIcon />AI 分析</button>}
    <button className="primary" disabled={!details || details.changed || level === 'keep'} onClick={clean}><TrashSimpleIcon />移至回收站</button></>}>
    <div className="stack">
      <div className="row"><FileGlyph file={item} /><div className="shrink"><h3>{item.name}</h3>
        <small>{formatSize(item.size)} · {group(item)} · {item.description}</small></div></div>
      <div><small>完整路径</small><div className="row between"><span className="file-path">{item.path}</span>
        <button className="icon" aria-label="复制路径" onClick={async () => {
          try { await navigator.clipboard.writeText(item.path); setCopied('已复制路径'); } catch (err) { setCopied(errorText(err)); }
        }}><CopyIcon /></button></div>{copied && <small>{copied}</small>}</div>
      <div className="row between"><span>最后修改</span><b>{item.mtimeMs > 0 ? new Date(item.mtimeMs).toLocaleString('zh-CN') : '未知'}</b></div>
      {details?.created && !details.changed ? <div className="row between"><span>创建时间</span>
        <b>{new Date(details.created).toLocaleString('zh-CN')}</b></div> : null}
      {details?.accessed && !details.changed ? <div className="row between"><span>上次访问（系统记录）</span>
        <b>{new Date(details.accessed).toLocaleString('zh-CN')}</b></div> : null}
      <div><div className="row between"><span>本地规则</span><Risk level={item.safety} /></div>
        <p>{details?.reason || '正在核对文件信息…'}</p></div>
      {item.ai && <div className="ai-answer"><div className="row"><SparkleIcon weight="fill" /><b>AI 意见 · {item.ai.type || '文件分析'}</b></div>
        <p>{item.ai.purpose}</p><p>{item.ai.reason}</p></div>}
      <div className={details?.changed ? 'notice warning' : 'notice'}><LockKeyIcon />{details?.changed ?
        '文件状态已改变或不可访问，请重新扫描。' : level === 'keep' ? '该文件已受保护，无法通过本应用清理。' :
        level === 'caution' ? '可能是个人或应用数据，请核对用途后再决定。' : '符合默认清理条件，操作前仍会再次复核。'}</div>
    </div>
  </Dialog>;
}
