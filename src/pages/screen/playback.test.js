import { expect, test } from 'vitest'
import { dotsOf } from './Playback'

const at = (clock) => ({ id: clock, occurredAt: `2026-12-29T${clock}:00+08:00` })
const times = Array.from({ length: 49 }, (_, i) => Date.parse('2026-12-29T16:40:00+08:00') + i * 300_000) // 到 20:40

test('负荷最多晚 10 分钟，这时候刚发生的告警也画在最右边', () => {
  const dots = dotsOf([at('20:49'), at('20:48'), at('18:40'), at('16:00')], times, 700)
  expect(dots.map((d) => [d.pos, d.items.map((e) => e.id)])).toEqual([[0.5, ['18:40']], [1, ['20:48', '20:49']]])
})
