import * as ICONS from './icons'

export default function Icon({ name, size = 16, ...p }) {
  const Cmp = ICONS[name] || ICONS.Circle
  return <Cmp size={size} strokeWidth={2} {...p} />
}
