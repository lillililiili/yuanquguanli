const form = document.querySelector('#park-login')
const error = document.querySelector('#login-error')
const password = form.elements.password
const salt = '__PARK_SALT__'
const session = 'park-tab-v1'
const encode = s => new TextEncoder().encode(s)
const bytes = s => Uint8Array.fromBase64 ? Uint8Array.fromBase64(s) : Uint8Array.from(atob(s), c=>c.charCodeAt(0))
const submit = form.querySelector('[type=submit]')
for (const storage of [localStorage, sessionStorage]) storage.removeItem('sp-auth')
document.querySelector('.login-reveal').onclick = e => {
  const visible = password.type === 'password'
  password.type = visible ? 'text' : 'password'
  e.currentTarget.textContent = visible ? '隐藏' : '显示'
}
async function open(keyBytes, keep) {
  const key = await crypto.subtle.importKey('raw',keyBytes,'AES-GCM',false,['decrypt'])
  const unlock = buffer => crypto.subtle.decrypt({name:'AES-GCM', iv:buffer.subarray(0,12)},key,buffer.subarray(12))
  await unlock(bytes('__PARK_TEST__'))
  const packed = document.getElementById('sealed')
  const code = packed.textContent
  const script = document.createElement('script')
  script.type='module'
  if (code) {
    const plaintext = await unlock(bytes(code))
    const stream = new Blob([plaintext]).stream().pipeThrough(new DecompressionStream('gzip'))
    script.textContent = await new Response(stream).text()
  } else script.src = '/src/main.jsx'
  if (keep) sessionStorage.setItem(session, JSON.stringify({salt, until:Date.now()+8*3600000, value:btoa(String.fromCharCode(...keyBytes))}))
  if (submit.disabled) sessionStorage.setItem('park-login-record','1')
  password.value=''
  packed.remove()
  document.querySelector('.login').remove()
  document.body.appendChild(script)
}
form.onsubmit = async e => {
  e.preventDefault()
  if(submit.disabled) return
  error.textContent=''
  if(!crypto.subtle || !window.DecompressionStream) {
    error.textContent='请使用新版浏览器，通过 HTTPS、本机地址或离线文件登录。'
    return
  }
  submit.disabled = true
  submit.textContent='正在验证…'
  try {
    const input = encode(form.elements.username.value.trim()+'\n'+password.value)
    const base = await crypto.subtle.importKey('raw',input,'PBKDF2',false,['deriveBits'])
    const derived = await crypto.subtle.deriveBits({name:'PBKDF2',hash:'SHA-256',salt:encode(salt),iterations:600000},base,256)
    sessionStorage.removeItem(session)
    await open(new Uint8Array(derived), form.elements.remember.checked)
  } catch {
    error.textContent='账号或密码不正确，请重新输入。'
    password.value=''
    password.focus()
    submit.disabled=false
    submit.textContent='登 录'
  }
}
try {
  const item = JSON.parse(sessionStorage.getItem(session))
  if(item?.salt===salt && item.until>Date.now()) await open(bytes(item.value),false)
  else sessionStorage.removeItem(session)
} catch { sessionStorage.removeItem(session) }
