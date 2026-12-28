import { memo, useState } from 'react';
import Markdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { CheckCircleIcon, GearSixIcon, GlobeSimpleIcon, PaperPlaneTiltIcon, PencilSimpleIcon,
  PlusIcon, SparkleIcon, TrashSimpleIcon } from '@phosphor-icons/react';
import { Helper } from '../components/Cats';
import providers from '../../electron/providers.json';
import { api, errorText } from '../shared/utils';
import { Dialog } from '../components/UI';

// 回复仅用于展示。禁止嵌入 HTML 或远程图片，链接经用户点击后在系统浏览器打开。
const Reply = memo(function Reply({ text, onError }: { text: string; onError: (message: string) => void }) {
  return <Markdown skipHtml remarkPlugins={[remarkGfm]} components={{
    img: ({ alt }) => alt,
    a: ({ href, children }) => {
      if (!href || !URL.canParse(href)) return children;
      const url = new URL(href);
      if (url.protocol !== 'https:' || url.username || url.password) return children;
      return <a href={url.href} title={url.href} onClick={event => {
        event.preventDefault();
        api.openExternal(url.href).catch(err => onError(errorText(err)));
      }}>{children}</a>;
    },
    table: ({ children }) => <div className="chat-table"><table>{children}</table></div>,
  }}>{text}</Markdown>;
});

function Editor({ initial, close, save }: {
  initial?: Preset; close: () => void; save: (preset: Preset) => Promise<void>;
}) {
  const [form, setForm] = useState<Preset>(initial || {
    name: '', mode: 'preset', provider: 'deepseek', model: providers.deepseek.model, endpoint: providers.deepseek.endpoint, apiKey: '',
  });
  const [state, setState] = useState<'testing' | 'saving'>();
  const [error, setError] = useState('');
  const [ok, setOK] = useState(false);
  const valid = !!(form.model?.trim() && form.endpoint?.trim() && form.apiKey?.trim());
  function change(patch: Partial<Preset>) {
    setForm({ ...form, ...patch });
    setOK(false);
    setError('');
  }
  async function submit(test: boolean) {
    setState(test ? 'testing' : 'saving');
    setError('');
    setOK(false);
    try {
      if (test) { await api.testAI(form); setOK(true); }
      else await save({ ...form, name: form.name.trim() });
    } catch (err) { setError(errorText(err)); }
    finally { setState(undefined); }
  }
  return <Dialog title={initial ? '编辑 AI 配置' : '添加 AI 配置'} onClose={state ? undefined : close}
    footer={<><button className="secondary" onClick={() => submit(true)} disabled={!valid || !!state}>
      {state === 'testing' ? '连接中…' : '测试连接'}</button>
      <button className="primary" onClick={() => submit(false)} disabled={!valid || !form.name.trim() || !!state}>保存并启用</button></>}>
    <fieldset disabled={!!state} className="stack editor">
      <label>配置名称<input value={form.name} maxLength={40} placeholder="例如：我的 DeepSeek" onChange={e => change({ name: e.target.value })} /></label>
      <label>提供商<select value={form.mode === 'custom' ? 'custom' : form.provider}
        onChange={e => {
          if (e.target.value === 'custom') return change({ mode: 'custom', provider: undefined, endpoint: '', model: '', apiKey: '' });
          const provider = e.target.value as keyof typeof providers;
          change({ provider, mode: 'preset', endpoint: providers[provider].endpoint, model: providers[provider].model, apiKey: '' });
        }}>
        {Object.entries(providers).map(([key, provider]) => <option key={key} value={key}>{provider.label}</option>)}
        <option value="custom">自定义 · OpenAI 兼容接口</option>
      </select></label>
      <label>服务地址<input type="url" value={form.endpoint || ''} onChange={e => change({ endpoint: e.target.value })} placeholder="https://example.com/v1" /></label>
      <label>模型名称<input value={form.model || ''} onChange={e => change({ model: e.target.value })} /></label>
      <label>API Key<input type="password" autoComplete="off" value={form.apiKey || ''} placeholder="输入密钥" onChange={e => change({ apiKey: e.target.value })} /></label>
      {form.provider && form.mode === 'preset' && <button className="link" onClick={() => api.openExternal(providers[form.provider!].site)}>
        <GlobeSimpleIcon />访问 {providers[form.provider].label}</button>}
      <small>连接测试会向上方地址发送一条短消息。密钥随配置保存在本机，使用前请核对服务地址。</small>
      {error && <p role="alert">{error}</p>}
      {ok && <p className="success">连接成功</p>}
    </fieldset>
  </Dialog>;
}

export default function AIAssistant({ value, update, clear, go }: {
  value: AIState; update: (state: AIState) => Promise<void>; clear: () => Promise<void>; go: (page: Page) => void;
}) {
  const [editing, setEditing] = useState<number>();
  const [confirm, setConfirm] = useState<'disable' | 'cache' | number>();
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');
  const enabled = value.config.mode !== 'disabled';
  const presets = value.presets;
  async function change(next: AIState) {
    try { await update(next); setMessages([]); setError(''); }
    catch (err) { setError(errorText(err)); }
  }
  async function save(preset: Preset) {
    if (presets.some((item, i) => i !== editing && item.name === preset.name)) throw new Error('配置名称已存在');
    const next = [...presets];
    next[editing!] = preset;
    await update({ config: preset, active: preset.name, presets: next });
    setMessages([]);
    setEditing(undefined);
  }
  async function accept() {
    if (confirm === 'cache') {
      try { await clear(); } catch (err) { setError(errorText(err)); }
    } else if (confirm === 'disable') await change({ ...value, config: { mode: 'disabled' } });
    else {
      const active = presets[confirm!].name === value.active;
      await change({ presets: presets.filter((_, i) => i !== confirm), active: active ? '' : value.active,
        config: active ? { mode: 'disabled' } : value.config });
    }
    setConfirm(undefined);
  }
  async function send() {
    if (!draft.trim() || sending) return;
    const next = [...messages, { role: 'user' as const, content: draft.trim() }];
    setSending(true);
    setError('');
    try {
      const reply = await api.sendAIMessage(next.slice(-9));
      setMessages([...next, { role: 'assistant', content: reply }]);
      setDraft('');
    } catch (err) { setError(errorText(err)); }
    finally { setSending(false); }
  }
  return <div className="stack">
    <header className="page-header row between">
      <div className="row">
        {enabled && <Helper job="ai" />}
        <div><h1>AI 助手</h1><p>可在空间地图中分析清理候选，也可逐个分析文件。AI 不能解除本地保护。</p></div>
      </div>
      <button className="primary" disabled={!api || sending} onClick={() => setEditing(presets.length)}><PlusIcon />添加配置</button>
    </header>
    <section className={'panel glass stack' + (enabled ? '' : ' ai-intro')}>
      {!enabled && <Helper job="ai" />}
      <div className="row between"><h2 className="row"><SparkleIcon weight="duotone" />{enabled ? value.active || value.config.model : 'AI 分析未启用'}</h2>
        {enabled && <button className="link" disabled={sending} onClick={() => setConfirm('disable')}>停用 AI</button>}</div>
      {!enabled && <p>扫描和清理都能离线完成。遇到拿不准的文件，可以启用 AI 帮你判断用途。只有确认分析后，才会将文件信息发送给所选服务。</p>}
      {enabled && <>
        <p>在大文件列表中可批量分析，也可直接在这里提问。聊天只发送你输入的对话，不会自动附带扫描记录。</p>
        {!messages.length && <div className="row suggestions">
          {['安装包用完能删吗？', '模型文件一般存在哪里？', '如何确认缓存可以清理？'].map(text =>
            <button key={text} className="secondary" disabled={sending} onClick={() => setDraft(text)}>{text}</button>)}
        </div>}
        {messages.map((msg, i) => <div className={'chat ' + msg.role} key={i}>
          {msg.role === 'assistant' ? <Reply text={msg.content} onError={setError} /> : msg.content}
        </div>)}
        <div className="row">
          <input className="grow" value={draft} maxLength={2000} aria-label="向 AI 提问" disabled={sending}
            placeholder="例如：安装程序用过之后还要留着吗？" onChange={e => setDraft(e.target.value)}
            onKeyDown={e => { if (e.key === 'Enter' && !e.nativeEvent.isComposing) send(); }} />
          <button className="primary" disabled={!draft.trim() || sending} onClick={send}><PaperPlaneTiltIcon />{sending ? '思考中…' : '发送'}</button>
        </div>
        <div className="row between"><button className="link" onClick={() => go('large')}>去分析大文件</button>
          <button className="link" onClick={() => go('space')}>去空间地图</button>
          {!!messages.length && <button className="link muted" disabled={sending} onClick={() => setMessages([])}>清空对话</button>}</div>
      </>}
      {error && <p role="alert">{error}</p>}
    </section>
    <section className="panel glass"><h2 className="row"><GearSixIcon />服务配置</h2>
      {!presets.length && <p className="support">支持 DeepSeek、MiniMax、硅基流动、Agnes AI 及自定义服务。</p>}
      {presets.map((preset, i) => <div className="setting row" key={preset.name}>
        <div className="grow shrink"><b>{preset.name}</b><small className="ellipsis">{preset.model}</small></div>
        {enabled && value.active === preset.name ? <span className="success row"><CheckCircleIcon />使用中</span> :
          <button className="secondary" disabled={sending} onClick={() => change({ ...value, active: preset.name, config: preset })}>启用</button>}
        <button className="icon" aria-label={'编辑 ' + preset.name} disabled={sending} onClick={() => setEditing(i)}><PencilSimpleIcon /></button>
        <button className="icon" aria-label={'删除 ' + preset.name} disabled={sending} onClick={() => setConfirm(i)}><TrashSimpleIcon /></button>
      </div>)}
      <div className="row between setting"><div><b>分析记录</b><small>文件大小和修改时间一致时可复用本地意见。</small></div>
        <button className="secondary" disabled={!api} onClick={() => setConfirm('cache')}>清除缓存</button></div>
    </section>
    {editing !== undefined && <Editor initial={presets[editing]} close={() => setEditing(undefined)} save={save} />}
    {confirm !== undefined && <Dialog title={confirm === 'cache' ? '清除 AI 分析缓存？' : confirm === 'disable' ? '停用 AI 助手？' : '删除这套配置？'}
      onClose={() => setConfirm(undefined)} footer={<><button className="secondary" onClick={() => setConfirm(undefined)}>取消</button>
        <button className="danger" onClick={accept}>确认</button></>}>
      <p>{confirm === 'cache' ? '缓存的分析意见将被移除。不会删除磁盘上扫描到的文件。' :
        confirm === 'disable' ? '已保存的配置会保留，可以随时重新启用。' : '配置和其中的密钥将从本机移除，使用中的配置会停用。'}</p>
    </Dialog>}
  </div>;
}
