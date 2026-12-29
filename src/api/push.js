// 实时推送。用法：useEffect(() => subscribe('event', onMessage, reload), [])
// 断线会自动重连，重连后调一次 reload 补上中间漏掉的。
const topics = new Map() // 主题 -> Set<{onMessage, onReconnect}>
let socket = null
let timer = null
let tries = 0
let wasOpen = false

function sendTopics() {
  if (socket?.readyState === WebSocket.OPEN) socket.send(JSON.stringify({ topics: [...topics.keys()] }))
}

function connect() {
  clearTimeout(timer)
  if (!topics.size || (socket && socket.readyState <= WebSocket.OPEN)) return
  const s = new WebSocket(location.origin.replace(/^http/, 'ws') + '/ws')
  socket = s
  s.onopen = () => {
    tries = 0
    sendTopics()
    if (wasOpen) topics.forEach((set) => set.forEach((x) => x.onReconnect?.()))
    wasOpen = true
  }
  s.onmessage = (e) => {
    const m = JSON.parse(e.data)
    topics.get(m.topic)?.forEach((x) => x.onMessage(m))
  }
  s.onclose = (e) => {
    if (socket !== s) return
    socket = null
    if (e.code === 4401 || !topics.size) return // 登录失效，不再重连
    timer = setTimeout(connect, Math.min(30_000, 1000 * 2 ** tries++))
  }
}

export function subscribe(topic, onMessage, onReconnect) {
  const item = { onMessage, onReconnect }
  if (!topics.has(topic)) topics.set(topic, new Set())
  topics.get(topic).add(item)
  connect()
  sendTopics()
  return () => {
    topics.get(topic)?.delete(item)
    if (!topics.get(topic)?.size) topics.delete(topic)
    if (topics.size) sendTopics()
    else disconnect()
  }
}

export function disconnect() {
  clearTimeout(timer)
  wasOpen = false
  const s = socket
  socket = null
  s?.close()
}
