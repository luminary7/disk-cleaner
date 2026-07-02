/**
 * 公共工具函数与类型
 */

/**
 * 应用阶段类型 — 极简模式的七阶段状态机
 */
export type Phase = 'idle' | 'scanning' | 'scan-done' | 'cleaning' | 'restoring' | 'clean-done' | 'error';

/**
 * 格式化字节数为可读大小字符串
 */
export function formatSize(bytes: number): string {
  if (bytes >= 1073741824) return (bytes / 1073741824).toFixed(2) + ' GB';
  if (bytes >= 1048576) return (bytes / 1048576).toFixed(1) + ' MB';
  if (bytes >= 1024) return (bytes / 1024).toFixed(0) + ' KB';
  return bytes + ' B';
}

/**
 * 计算百分比
 */
export function formatPercent(value: number, total: number): string {
  if (total <= 0) return '0%';
  return `${((value / total) * 100).toFixed(2)}%`;
}
