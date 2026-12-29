// 页面之间传消息和跳转。不依赖任何业务数据。
const bus = new Map()
export const ui = {
  on(name, fn) {
    if (!bus.has(name)) bus.set(name, new Set())
    bus.get(name).add(fn)
    return () => bus.get(name).delete(fn)
  },
  emit(name, ...args) {
    ;(bus.get(name) || []).forEach((fn) => fn(...args))
  },
}
export function toast(text, type = 'info') {
  ui.emit('toast', { text, type, id: Math.random() })
}
export function go(hash) {
  if (location.hash !== hash) location.hash = hash
}
