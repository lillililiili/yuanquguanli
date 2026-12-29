import * as L from 'lucide-react'
export default function Icon({ name, size = 16, ...p }) {
  const Cmp = L[name] || L.Circle
  return <Cmp size={size} strokeWidth={2} {...p} />
}
export const CAT_ICON = { 环境: 'Thermometer', 能源: 'Zap', 安防: 'ShieldAlert', 消防: 'Flame', 设备: 'Wrench', 通行: 'Car' }
export const CAT_COLOR = { 环境: '#e5484d', 能源: '#f08c2e', 安防: '#7c5cff', 消防: '#e5484d', 设备: '#3b82f6', 通行: '#0a8f80' }
export const LEVEL_COLOR = { 紧急: '#e5484d', 重要: '#f08c2e', 一般: '#3b82f6' }
