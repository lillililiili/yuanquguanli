// 楼栋按用途用什么图标
const ICONS = { LAB: 'FlaskConical', TRAIN: 'Building', CANTEEN: 'Utensils', POWER: 'Zap', STORAGE: 'BatteryCharging' }
export const buildingIcon = (b) => ICONS[b.usageType] || 'Building2'
