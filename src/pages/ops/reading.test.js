import { expect, test } from 'vitest'
import { isNumber, normal, offset, reading } from './reading'

test('读数显示成中文，不补 0，不露英文', () => {
  expect(reading({ code: 'mode', text: 'COOL' })).toEqual({ value: '制冷' })
  expect(reading({ code: 'switch', value: 1 }, 'CABINET').value).toBe('合闸')
  expect(reading({ code: 'switch', value: 0 }, 'AC').value).toBe('关')
  expect(reading({ code: 'temp_c', value: null, unit: '℃' })).toEqual({ value: '—' })
  expect(reading({ code: 'temp_c', value: 26.5, unit: '℃' })).toEqual({ value: '26.5', unit: '℃' })
  expect(reading({ code: 'kwh', value: 1234.567 }).value).toBe('1,234.57')
  expect(reading({ code: 'p', value: -20 }).value).toBe('-20')
})

test('范围和高低', () => {
  expect(normal({ normalMin: 16, normalMax: 28, unit: '℃' })).toBe('16～28 ℃')
  expect(normal({ normalMax: 80 })).toBe('≤ 80')
  expect(normal({})).toBe('')
  expect(offset({ value: 80.001, normalMax: 80 })).toBe('偏高') // 先比再四舍五入
  expect(offset({ value: 80, normalMax: 80 })).toBe('')
  expect(offset({ value: 0, normalMin: 1 })).toBe('偏低')
  expect(offset({ value: null, normalMin: 1 })).toBe('')
  expect(isNumber({ code: 'switch', value: 1 })).toBe(false)
})
