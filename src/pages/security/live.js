// 播放视频服务推来的实时画面。它用 WebSocket 一段段发 fMP4，这里接起来交给 <video>
const text = (b, at) => String.fromCharCode(b[at], b[at + 1], b[at + 2], b[at + 3])
const size = (b, at) => ((b[at] << 24) | (b[at + 1] << 16) | (b[at + 2] << 8) | b[at + 3]) >>> 0
const hex = (n) => n.toString(16).padStart(2, '0')

function find(b, name) {
  for (let i = 0; i + 4 <= b.length; i++) if (text(b, i) === name) return i + 4
  return -1
}

/** 开头的说明部分到齐了没有，到齐返回它的长度 */
export function headLength(b) {
  for (let at = 0; at + 8 <= b.length && size(b, at) >= 8; at += size(b, at)) {
    if (text(b, at + 4) === 'moov') return at + size(b, at) <= b.length ? at + size(b, at) : 0
  }
  return 0
}

/** 从说明部分看出编码，浏览器要先知道才能放。认不出返回 null */
export function codecsOf(b) {
  const out = []
  let at = find(b, 'avcC')
  if (at > 0) out.push('avc1.' + hex(b[at + 1]) + hex(b[at + 2]) + hex(b[at + 3]))
  else if ((at = find(b, 'hvcC')) > 0) {
    let flags = 0
    for (let i = 0; i < 32; i++) if ((size(b, at + 2) >>> i) & 1) flags |= 1 << (31 - i)
    const limits = [...b.slice(at + 6, at + 12)]
    while (limits.length && !limits[limits.length - 1]) limits.pop()
    out.push([
      (find(b, 'hev1') > 0 ? 'hev1.' : 'hvc1.') + (b[at + 1] & 31), (flags >>> 0).toString(16),
      (b[at + 1] & 32 ? 'H' : 'L') + b[at + 12], ...limits.map((x) => x.toString(16).toUpperCase()),
    ].join('.'))
  } else return null
  if (find(b, 'mp4a') > 0) out.push('mp4a.40.2')
  return `video/mp4; codecs="${out.join(',')}"`
}

const join = (a, b) => {
  const out = new Uint8Array(a.length + b.length)
  out.set(a)
  out.set(b, a.length)
  return out
}

/** 开始播放，返回停止函数。onFail(原因) 只会调一次 */
export function playLive(video, url, onFail) {
  let over = false
  let head = new Uint8Array(0)
  let buffer = null
  const waiting = []
  const media = new MediaSource()
  const src = URL.createObjectURL(media)
  const socket = new WebSocket(url)
  socket.binaryType = 'arraybuffer'
  const quiet = setTimeout(() => fail('画面没有出来'), 15_000)

  function stop() {
    if (over) return
    over = true
    clearTimeout(quiet)
    socket.close()
    video.removeAttribute('src')
    video.load()
    URL.revokeObjectURL(src)
  }
  function fail(reason) {
    if (over) return
    stop()
    onFail(reason)
  }
  function feed() {
    if (over || !buffer || buffer.updating) return
    try {
      const b = video.buffered
      if (b.length) {
        const end = b.end(b.length - 1)
        // 落后太多就跳到最新，看过的只留 20 秒
        if (end - video.currentTime > 4 || video.currentTime < b.start(0)) video.currentTime = Math.max(b.start(b.length - 1), end - 0.5)
        if (video.currentTime - b.start(0) > 30) return buffer.remove(0, video.currentTime - 20)
      }
      if (waiting.length) buffer.appendBuffer(waiting.shift())
    } catch {
      fail('画面断了')
    }
  }
  function open() {
    if (over || buffer || media.readyState !== 'open' || !headLength(head)) return
    const type = codecsOf(head)
    if (!type || !MediaSource.isTypeSupported(type)) return fail('浏览器放不了这种视频编码')
    buffer = media.addSourceBuffer(type)
    buffer.addEventListener('updateend', feed)
    waiting.unshift(head)
    feed()
  }

  media.addEventListener('sourceopen', open)
  socket.onmessage = (e) => {
    const chunk = new Uint8Array(e.data)
    if (buffer) waiting.push(chunk)
    else head = join(head, chunk)
    buffer ? feed() : open()
  }
  socket.onclose = () => fail('画面断了')
  video.addEventListener('playing', () => clearTimeout(quiet), { once: true })
  video.addEventListener('error', () => !over && fail('画面断了'), { once: true })
  video.src = src
  video.play().catch(() => {}) // 静音可以自动播放；被打断时会走上面的断开
  return stop
}
