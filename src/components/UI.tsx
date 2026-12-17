import { useEffect, useId, useRef, type ReactNode } from 'react';
import {
  CheckCircleIcon, FileArchiveIcon, FileAudioIcon, FileCodeIcon, FileIcon, FileImageIcon,
  FileTextIcon, FileVideoIcon, HardDriveIcon, LockKeyIcon, WarningCircleIcon, XIcon,
} from '@phosphor-icons/react';
import { fileType, levels } from '../shared/utils';

interface DialogProps {
  title: string;
  children: ReactNode;
  onClose?: () => void;
  wide?: boolean;
  footer?: ReactNode;
}

export function Dialog({ title, children, onClose, wide, footer }: DialogProps) {
  const ref = useRef<HTMLDialogElement>(null);
  const id = useId();
  useEffect(() => {
    const el = ref.current!;
    el.showModal();
    return () => el.close();
  }, []);
  return (
    <dialog ref={ref} aria-labelledby={id} className={wide ? 'wide' : ''}
      onCancel={event => { event.preventDefault(); onClose?.(); }}
      onClick={event => { if (event.target === event.currentTarget) onClose?.(); }}>
      <div className="dialog-inner">
        <header className="row between"><h2 id={id}>{title}</h2>
          {onClose && <button className="icon" aria-label="关闭" onClick={onClose}><XIcon /></button>}
        </header>
        <div className="dialog-content">{children}</div>
        {footer && <footer className="row">{footer}</footer>}
      </div>
    </dialog>
  );
}

export function Risk({ level }: { level: Safety }) {
  const Icon = { keep: LockKeyIcon, caution: WarningCircleIcon, safe: CheckCircleIcon }[level];
  return <span className={'risk ' + level}><Icon weight="fill" />{levels[level]}</span>;
}

const glyphs: Record<string, typeof FileIcon> = {
  视频: FileVideoIcon, 图像: FileImageIcon, 音频: FileAudioIcon, 文档: FileTextIcon, 压缩包: FileArchiveIcon,
  程序: FileCodeIcon, 模型: FileCodeIcon, 磁盘镜像: HardDriveIcon,
};

export function FileGlyph({ file }: { file: ScanItem }) {
  const kind = fileType(file);
  const Icon = glyphs[kind] || FileIcon;
  return <span className="file-glyph" data-kind={kind}><Icon weight="duotone" /></span>;
}

export function Empty({ icon, title, text, children }: { icon: ReactNode; title: string; text?: string; children?: ReactNode }) {
  return <div className="empty"><span className="tile">{icon}</span><h3>{title}</h3>
    {text && <p>{text}</p>}{children}</div>;
}
