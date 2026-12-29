import { expect, it } from 'vitest'
import { toParams } from './logs.tab'

it('日期按北京时间算，结束那天整天都算', () => {
  expect(toParams({ keyword: 'a', startDate: '2026-12-29', endDate: '2026-12-29' })).toEqual({
    keyword: 'a', startAt: '2026-12-28T16:00:00.000Z', endAt: '2026-12-29T16:00:00.000Z',
  })
  expect(toParams({})).toEqual({ startAt: '', endAt: '' })
})
