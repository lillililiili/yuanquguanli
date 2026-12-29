import { expect, test } from 'vitest'
import { change } from './format'

test('和昨天比：多了、少了、持平、比不了', () => {
  expect(change(4)).toBe('↑4.0%')
  expect(change(-0.96)).toBe('↓1.0%')
  expect(change(1234.5)).toBe('↑1,234.5%')
  // 只差一点点，显示出来是 0.0，不带箭头
  expect(change(0.03)).toBe('持平')
  expect(change(-0.04)).toBe('持平')
  expect(change(0)).toBe('持平')
  expect(change(0.05)).toBe('↑0.1%')
  expect(change(null)).toBe('—')
  expect(change(undefined)).toBe('—')
})
