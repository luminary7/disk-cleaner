import { useRef } from 'react';
import duck from '../assets/themes/duck.wav';

export const themes = [
  { id: 'classic', name: '默认主题' },
  { id: 'strawberry', name: '草莓牛奶' },
  { id: 'mint', name: '薄荷水族馆' },
  { id: 'moon', name: '晚安月球' },
] as const;
export type Theme = typeof themes[number]['id'];
export type ClassicMode = 'system' | 'light' | 'dark';

export function savedTheme(): Theme {
  // 2.1.0 自动写入了草莓牛奶。只有另外两种皮肤能确定是用户主动选择的。
  const legacy = localStorage.theme;
  const choice = localStorage.themeChoice ?? (legacy === 'mint' || legacy === 'moon' ? legacy : 'classic');
  return themes.find(item => item.id === choice)?.id ?? 'classic';
}

export function savedClassicMode(): ClassicMode {
  const mode = localStorage.classicMode ?? localStorage.theme;
  return mode === 'light' || mode === 'dark' ? mode : 'system';
}

// 首页、品牌图标和主题选择器共享同一组分层素材。
export function CatScene() {
  return <span className="cat-scene" aria-hidden="true">
    <i className="moon" /><i className="orbit" />
    <i className="ssd" /><i className="jelly" />
    <i className="charm bubbles" /><i className="charm cat-heart" />
    <i className="charm detail-one" /><i className="charm detail-two" /><i className="charm detail-three" />
  </span>;
}

export function Mascot() {
  const audio = useRef<HTMLAudioElement>(null);
  function squeeze(event: React.MouseEvent<HTMLButtonElement>) {
    const button = event.currentTarget;
    const sound = audio.current!;
    if (localStorage.catSound !== 'off') {
      // 重用一个播放器，快速连按不会叠加音量。
      sound.currentTime = 0;
      void sound.play().catch(() => { /* 无音频设备时仍可互动 */ });
    }
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    // 从按住或上一次回弹的实际姿态继续，避免快速连按时跳回原位。
    const jelly = button.querySelector('.jelly')!;
    const start = getComputedStyle(jelly).transform;
    for (const animation of button.getAnimations({ subtree: true })) animation.cancel();
    jelly.animate([
      start, 'scale(1.135,.75)', 'scale(.91,1.14)', 'scale(1.057,.92)',
      'scale(.976,1.042)', 'scale(1.009,.986)', 'none',
    ].map(transform => ({ transform, easing: 'ease-in-out' })), 550);
    button.querySelector('.cat-heart')!.animate([
      { transform: 'translateY(18%) scale(.84)' },
      { transform: 'translateY(-44%) rotate(12deg) scale(1.25)', offset: .35 },
      { transform: 'none' },
    ], { duration: 530, easing: 'ease-out' });
  }
  return <div className="playground">
    <button className="mascot" aria-label="捏一捏红红" title="捏一捏红红" onClick={squeeze}>
      <CatScene />
      <audio ref={audio} preload="auto" src={duck} />
    </button>
  </div>;
}

export function Helper({ job }: { job: Mode | 'ai' | 'rules' | 'history' | 'overview' }) {
  return <span className={'helper helper-' + job} aria-hidden="true" />;
}
