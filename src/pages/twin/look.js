const ICONS = { LAB: 'FlaskConical', TRAIN: 'Building', CANTEEN: 'Utensils', POWER: 'Zap', STORAGE: 'BatteryCharging' }
export const buildingIcon = (b) => ICONS[b.usageType] || 'Building2'
export const levelColor = { URGENT: '#e5484d', IMPORTANT: '#f08c2e', NORMAL: '#3b82f6' }
