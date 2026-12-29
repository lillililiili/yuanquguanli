// 自动收集接好后端的页面，加页面不用改这个文件。
//
// pages/<页面>/xxx.tab.jsx    一个页签。只有一个页签时不显示页签栏
//   export const meta = { page: 'ops', tab: 'orders', name: '工单', order: 20, need: 'ops:view' }
//   export default function Orders({ params }) {}
//   page 是 nav.js 里的 key；need 可以写一项权限、几项权限的数组（有一项就行）或 null
//
// pages/<页面>/xxx.header.jsx 页头右侧的小工具，如消息铃铛
//   export const meta = { order: 10, need: null }
const collect = (files) =>
  Object.values(files)
    .map((m) => ({ ...m.meta, Component: m.default }))
    .sort((a, b) => a.order - b.order)

export const TABS = collect(import.meta.glob('./*/*.tab.jsx', { eager: true }))
export const HEADER_TOOLS = collect(import.meta.glob('./*/*.header.jsx', { eager: true }))
