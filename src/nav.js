// 页面目录。
// ready: true 的才是接好后端的页面；其余只在本机开发时能打开，打包时连同假数据一起去掉。
// 接好一页，就把它的 ready 改成 true，并从 fakePages.js 移到 App.jsx 的 PAGES。
export const NAV = [
  { key: 'home', name: '综合态势', need: 'home:view', ready: false },
  { key: 'twin', name: '数字孪生', need: 'twin:view', ready: false },
  { key: 'events', name: '事件中心', need: 'event:view', ready: false },
  { key: 'energy', name: '能源管理', need: 'energy:view', ready: false },
  { key: 'power', name: '供配电', need: 'power:view', ready: false },
  { key: 'security', name: '智慧安防', need: 'security:view', ready: false },
  { key: 'access', name: '通行管理', need: 'access:view', ready: false },
  { key: 'ops', name: '设备运维', need: 'ops:view', ready: false },
]
// 不在顶部导航里的页面
export const OTHER = [
  { key: 'departments', name: '部门', need: 'system:manage', ready: true },
  { key: 'system', name: '系统管理', need: 'system:manage', ready: false },
  { key: 'screen', name: '园区大屏', need: 'home:view', ready: false },
  { key: 'mobile', name: '我的工单', need: null, ready: false },
]

export const findPage = (key) => [...NAV, ...OTHER].find((p) => p.key === key)

/** 这个人现在能打开哪些 */
export const openPages = (list, permissions, dev) =>
  list.filter((p) => (p.ready || dev) && (!p.need || permissions.includes(p.need)))
