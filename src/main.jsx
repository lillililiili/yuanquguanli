import React from 'react'
import { createRoot } from 'react-dom/client'
import App from './App'
import { addLog } from './store'
if (sessionStorage.getItem('park-login-record')) {
  sessionStorage.removeItem('park-login-record')
  addLog('用户 admin 登录系统', '系统')
}
import './styles.css'
import './theme.css'
import './integration.css'

// 屏蔽浏览器无害的 ResizeObserver 循环提示
const RO_MSG = /ResizeObserver loop/
window.addEventListener('error', e => { if (RO_MSG.test(e.message)) { e.stopImmediatePropagation(); e.preventDefault() } }, true)
const _ce = console.error
console.error = (...a) => { if (RO_MSG.test(String(a[0]))) return; _ce(...a) }

createRoot(document.getElementById('root')).render(<App />)
