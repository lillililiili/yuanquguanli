// 导航里有哪些页面。页面能不能看，由 pages/ 下 .tab.jsx 里写的权限决定，见 registry.js
export const NAV = [
  { key: 'home', name: '综合态势' },
  { key: 'twin', name: '数字孪生' },
  { key: 'events', name: '事件中心' },
  { key: 'energy', name: '能源管理' },
  { key: 'power', name: '供配电' },
  { key: 'security', name: '智慧安防' },
  { key: 'access', name: '通行管理' },
  { key: 'ops', name: '设备运维' },
]
// 不在顶部导航里的页面
export const OTHER = [
  { key: 'mobile', name: '我的工单' },
  { key: 'system', name: '系统管理' },
  { key: 'screen', name: '园区大屏' },
]

export const findPage = (key) => [...NAV, ...OTHER].find((p) => p.key === key)

const allowed = (need, permissions) => !need || [need].flat().some((n) => permissions.includes(n))

/** 某一页里这个人能看的页签 */
export const openTabs = (tabs, page, permissions) => tabs.filter((t) => t.page === page && allowed(t.need, permissions))

/** 这个人能打开哪些页面：有一个能看的页签就算 */
export const openPages = (list, tabs, permissions) => list.filter((p) => openTabs(tabs, p.key, permissions).length > 0)

/** 地址里第一段是页签名就用它，其余是参数。例 ops/orders/12 → 页签 orders，参数 ['12'] */
export function pickTab(tabs, params) {
  const hit = tabs.find((t) => t.tab === params[0])
  return hit ? { tab: hit, params: params.slice(1) } : { tab: tabs[0], params }
}
