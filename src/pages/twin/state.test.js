import { describe, expect, it } from 'vitest'
import { COMMON, arrange, inGroup, roomWords } from './state'

const device = (id, roomId, displayStatus = 'ONLINE', category = 'AC') => ({ id, roomId, displayStatus, category })
const floor = (devices, events = []) => ({ rooms: [{ id: '1', name: '会议室' }, { id: '2', name: '档案室' }], devices, events })

describe('楼层分房间', () => {
  it('没划房间的设备放公共区域，没有就不显示', () => {
    expect(arrange(floor([device('a', '1'), device('b', null)])).common.devices.map((d) => d.id)).toEqual(['b'])
    expect(arrange(floor([device('a', '1')])).common).toBeNull()
  })
  it('有事件的房间标红，事件没写房间时按设备所在房间', () => {
    const { rooms } = arrange(floor([device('a', '2')], [{ id: 'e', deviceId: 'a', roomId: null }]))
    expect(rooms.map((r) => r.tone)).toEqual(['ok', 'danger'])
    expect(roomWords(rooms[1])).toBe('1 条告警')
  })
  it('整层的事件放公共区域', () => {
    expect(arrange(floor([], [{ id: 'e', deviceId: null, roomId: null }])).common).toMatchObject({ id: COMMON, tone: 'danger' })
  })
  it('没有读数的不算正常', () => {
    const { rooms } = arrange(floor([device('a', '1', 'UNKNOWN'), device('b', '1')]))
    expect(roomWords(rooms[0])).toBe('1 台没有读数')
    expect(roomWords(arrange(floor([device('a', '1'), device('b', '1', 'OFFLINE')])).rooms[0])).toBe('1 台离线')
  })
  it('每类设备都能归到一组', () => {
    expect(inGroup('all', device('a'))).toBe(true)
    expect(inGroup('hvac', device('a'))).toBe(true)
    expect(inGroup('power', device('a'))).toBe(false)
  })
})
