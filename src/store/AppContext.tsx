// AppContext 已弃用 — 所有页面使用各自独立的 useState 管理状态
// 保留此文件仅作为占位，防止后续重构时 import 报错
// TODO: 确认无任何引用后可删除此文件

export function AppProvider({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}

export function useAppState(): null {
  return null;
}
