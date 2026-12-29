import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import * as all from 'lucide-react'
import { expect, it } from 'vitest'
import * as ICONS from './icons'

it('页面里用到的图标都在 components/icons.js 里，没用到的不留', () => {
  const used = new Set(['Circle']) // 名字写错时用它顶上
  for (const f of readdirSync('src', { recursive: true }).filter((x) => /\.jsx?$/.test(x) && !x.includes('.test.'))) {
    for (const [, name] of readFileSync(join('src', f), 'utf8').matchAll(/['"]([A-Z][A-Za-z0-9]*)['"]/g)) if (all[name]) used.add(name)
  }
  const listed = Object.keys(ICONS)
  expect([...used].filter((x) => !listed.includes(x)), '要加上').toEqual([])
  expect(listed.filter((x) => !used.has(x)), '要删掉').toEqual([])
})
