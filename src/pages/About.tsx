import { useState } from 'react';
import { ArrowSquareOutIcon, CaretRightIcon, DownloadSimpleIcon, GithubLogoIcon, HeartIcon } from '@phosphor-icons/react';
import { api, errorText } from '../shared/utils';
import { Dialog } from '../components/UI';
import douyin from '../assets/ui/douyin.webp';
import rednote from '../assets/ui/red-note.webp';
import thumb from '../assets/bqb/thumb.webp';
import { CatScene } from '../components/Cats';

const DOUYIN_URL = 'https://www.douyin.com/user/MS4wLjABAAAAaKE9XNmNidFz3kXtZcoyxzVOPRN02nvlixNzwU0wSQsITXlZP6wWn8uG-_2kR9nk?from_tab_name=main&is_search=0&list_name=fans&nt=0';
const XHS_URL = 'https://www.xiaohongshu.com/user/profile/6107f74600000000010021ba?xsec_token=ABqHv2xwRDm21nl0aQAKUuXzKDIR9LmqqujXuU8fsQESU%3D&xsec_source=pc_search&m_source=itab';
const releases = 'https://github.com/luminary7/disk-cleaner/releases';

export default function About({ info, status, go, notify }: {
  info?: AppInfo; status: UpdateStatus; go: (page: Page) => void; notify: (text: string) => void;
}) {
  const [egg, setEgg] = useState(false);
  const [install, setInstall] = useState(false);
  const state = status.status;
  const labels = { idle: '检查更新', current: '重新检查', checking: '检查中…', available: '下载更新', downloading: '下载中…', ready: '重启安装', error: '重试' };
  const details = {
    idle: info?.packaged ? '通过 GitHub Releases 检查新版本' : '安装版支持在线更新',
    current: '已是最新版本', checking: '正在连接 GitHub…', available: '发现新版本 v' + status.version,
    downloading: '正在下载 · ' + (status.percent || 0) + '%', ready: '更新已就绪 · v' + status.version,
    error: status.message || '未能完成更新，请稍后重试。',
  };
  async function handleUpdate() {
    try {
      if (state === 'ready') setInstall(true);
      else if (state === 'available') await api.downloadUpdate();
      else await api.checkForUpdates();
    } catch (err) { notify(errorText(err)); }
  }
  const link = (url: string) => api.openExternal(url).catch(err => notify(errorText(err)));
  return <div className="stack">
    <header className="page-header"><h1>关于与更新</h1></header>
    <section className="panel glass about">
      <div className="row">
        <div className="about-art"><CatScene /></div>
        <div><h2>我的磁盘怎么红红的，是要谈恋爱了吗</h2>
          <p>磁盘红红 · v{info?.version || '2.1.1'} · MIT</p>
          <button className="link" onClick={() => setEgg(true)}><HeartIcon weight="fill" />不可以点我哦</button>
        </div>
      </div>
      <div className="row between setting">
        <div className="shrink"><b>软件更新</b><small title={status.message}>{details[state]}</small>
          {state === 'downloading' && <progress value={status.percent} max="100" />}</div>
        <button className="primary" onClick={handleUpdate} disabled={!info?.packaged || state === 'checking' || state === 'downloading'}>
          <DownloadSimpleIcon />{labels[state]}</button>
      </div>
      <button className="setting row" onClick={() => go('changes')}>更新看板<CaretRightIcon className="push" /></button>
      <button className="setting row" disabled={!api} onClick={() => link(releases)}><GithubLogoIcon />GitHub 发布页<ArrowSquareOutIcon className="push" /></button>
    </section>
    <section className="panel glass">
      <h2>7号只会咕咕咕</h2>
      <button className="setting row" disabled={!api} onClick={() => link(DOUYIN_URL)}><img src={douyin} alt="" />抖音<ArrowSquareOutIcon className="push" /></button>
      <button className="setting row" disabled={!api} onClick={() => link(XHS_URL)}><img src={rednote} alt="" />小红书<ArrowSquareOutIcon className="push" /></button>
    </section>
    {info && <small>Windows · Electron {info.electron} · Chromium {info.chrome} · Node.js {info.node}</small>}
    <small>© {new Date().getFullYear()} 7号只会咕咕咕 · React、Electron、TypeScript、Phosphor、Vite</small>
    {egg && <Dialog title="没有用的彩蛋 +1" onClose={() => setEgg(false)}>
      <div className="egg stack"><img src={thumb} alt="点赞" /><p>各位老大好，这是我的第一款 Vibe Coding 正式发布的作品，可能有很多不足之处，希望大家可以谅解，我都会慢慢完善。有软件上的问题反馈或者你对 Vibe Coding 有问题，都可以随时联系我，只要主包有空都会帮你们解答。非常感谢各位老大的支持！</p>
        <h3>最后就是希望大家可以天天开心，万事如意～</h3></div>
    </Dialog>}
    {install && <Dialog title="重启并安装更新？" onClose={() => setInstall(false)}
      footer={<><button className="secondary" onClick={() => setInstall(false)}>稍后</button><button className="primary"
        onClick={() => api.installUpdate().catch(err => notify(errorText(err)))}>确认重启</button></>}>
      <p>本次扫描结果和撤销记录不会保留，请先完成当前操作。</p>
    </Dialog>}
  </div>;
}
