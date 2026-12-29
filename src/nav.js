// 导航里有哪些页面。页面做没做好，由 pages/ 下有没有对应的 .tab.jsx 决定，见 registry.js
export const NAV = [
  { key: 'home', name: '综合态势', need: 'home:view' },
  { key: 'twin', name: '数字孪生', need: 'twin:view' },
  { key: 'events', name: '事件中心', need: 'event:view' },
  { key: 'energy', name: '能源管理', need: 'energy:view' },
  { key: 'power', name: '供配电', need: 'power:view' },
  { key: 'security', name: '智慧安防', need: 'security:view' },
  { key: 'access', name: '通行管理', need: 'access:view' },
  { key: 'ops', name: '设备运维', need: 'ops:view' },
]
// 不在顶部导航里的页面
export const OTHER = [
  { key: 'mobile', name: '我的工单', need: null },
  { key: 'system', name: '系统管理', need: 'system:manage' },
  { key: 'screen', name: '园区大屏', need: 'home:view' },
]

export const findPage = (key) => [...NAV, ...OTHER].find((p) => p.key === key)

const allowed = (need, permissions) => !need || [need].flat().some((n) => permissions.includes(n))

/** 某一页里这个人能看的页签 */
export const openTabs = (tabs, page, permissions) => tabs.filter((t) => t.page === page && allowed(t.need, permissions))

/** 这个人能打开哪些页面。dev 为真时，没做好的页面也列出来，显示假数据 */
export const openPages = (list, tabs, permissions, dev) =>
  list.filter((p) =>
    tabs.some((t) => t.page === p.key)
      ? openTabs(tabs, p.key, permissions).length > 0
      : dev && allowed(p.need, permissions))

/** 地址里第一段是页签名就用它，其余是参数。例 ops/orders/12 → 页签 orders，参数 ['12'] */
export function pickTab(tabs, params) {
  const hit = tabs.find((t) => t.tab === params[0])
  return hit ? { tab: hit, params: params.slice(1) } : { tab: tabs[0], params }
}
