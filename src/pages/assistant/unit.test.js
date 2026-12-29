import { expect, test } from 'vitest'
import { split } from './unit'

test('单位跟在数后面', () => {
  expect(split('新增事件 件', 1)).toEqual(['新增事件', '1 件'])
  expect(split('发电量 kWh', 9115.71)).toEqual(['发电量', '9,115.71 kWh'])
  expect(split('在线率 %', 100)).toEqual(['在线率', '100%'])
  expect(split('完成工单平均用时 分钟', 0.1)).toEqual(['完成工单平均用时', '0.1 分钟'])
})
test('没有数只显示横线，没单位的和文字不动', () => {
  expect(split('比前一天同一时刻 %', null)).toEqual(['比前一天同一时刻', '—'])
  expect(split('摄像机台数', 126)).toEqual(['摄像机台数', '126'])
  expect(split('EV-20261229-001 空调坏了 2 台', '紧急，待研判')).toEqual(['EV-20261229-001 空调坏了 2 台', '紧急，待研判'])
})
