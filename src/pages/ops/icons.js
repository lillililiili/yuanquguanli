// 设备类型用什么图标。台账和数字孪生共用
const ICONS = {
  TRANSFORMER: 'UtilityPole', CABINET: 'PanelsTopLeft', BMS: 'BatteryCharging', PCS: 'BatteryCharging', PV_INVERTER: 'Sun',
  AHU: 'Fan', FAN: 'Fan', AC: 'AirVent', PUMP: 'Droplets', ELEVATOR: 'ArrowUpDown', CHARGER: 'PlugZap', METER: 'Gauge',
  LIGHT: 'Lightbulb', SMOKE: 'Flame', ENV: 'Thermometer', DOOR: 'DoorOpen', GATE: 'DoorOpen', CAMERA: 'Camera', PERIMETER: 'Radar',
}
export const iconOf = (category) => ICONS[category] || 'Box'
