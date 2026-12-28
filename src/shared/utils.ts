export const api = window.electronAPI;
export const inspectLimit = 50000;
export const levels = { safe: '可清理', caution: '需确认', keep: '已保护' };
export const categories = { temp: '临时文件', browser: '浏览器缓存', app: '应用缓存', system: '系统缓存', 'large-file': '大文件' };

export function formatSize(bytes: number) {
  if (!bytes) return '0 B';
  const unit = Math.min(4, Math.max(0, Math.floor(Math.log(bytes) / Math.log(1024))));
  const value = bytes / 1024 ** unit;
  return `${Number(value.toFixed(unit === 0 ? 0 : value >= 100 ? 1 : 2))} ${['B', 'KB', 'MB', 'GB', 'TB'][unit]}`;
}

export const count = (value: number) => value.toLocaleString('zh-CN');
export const sum = (files: ScanItem[]) => files.reduce((total, file) => total + file.size, 0);
export const duration = (ms: number) => ms < 1000 ? ms + ' 毫秒' : (ms / 1000).toFixed(2) + ' 秒';
export const time = (ms: number) => new Date(ms).toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' });
export const location = (options: ScanOptions) => options.folder || options.drives.map(d => d[0] + ' 盘').join('、');
export const errorText = (error: unknown) => String(error).replace(/^Error: (?:Error invoking remote method '[^']+': (?:Error: )?)?/, '');

export function safety(file: ScanItem): Safety {
  if (file.safety === 'keep' || file.ai?.safety === 'keep') return 'keep';
  return file.safety === 'caution' || file.ai?.safety === 'caution' ? 'caution' : 'safe';
}

const kinds: Record<string, string> = {
  视频: 'mp4 mkv mov avi wmv ts m4v webm flv',
  图像: 'jpg jpeg png gif bmp svg webp psd heic raw',
  音频: 'mp3 wav flac aac ogg m4a',
  文档: 'pdf doc docx xls xlsx ppt pptx csv txt md',
  压缩包: 'zip rar 7z tar gz bz2 xz',
  程序: 'msi exe dll apk appx cab',
  模型: 'safetensors ckpt pt pth gguf onnx h5 tflite weights model',
  磁盘镜像: 'vhd vhdx vmdk qcow2 iso img',
  数据: 'db sqlite sqlite3 bin pak obb dat',
  缓存: 'tmp log cache bak old dmp swp',
};
const extensions = new Map(Object.entries(kinds).flatMap(([kind, list]) => list.split(' ').map(ext => [ext, kind] as const)));
export function fileType(file: ScanItem) {
  return extensions.get(file.name.slice(file.name.lastIndexOf('.') + 1).toLowerCase()) || '其他';
}
export const group = (file: ScanItem) => file.category === 'large-file' ? fileType(file) : categories[file.category];
export const parentOf = (file: ScanItem) => file.path.slice(0, file.path.lastIndexOf('\\') + 1);
