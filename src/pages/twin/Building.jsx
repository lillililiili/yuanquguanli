// P04 楼栋：左边选楼层，右边档案、分层用电、没归档的告警
import { useMemo, useState } from 'react'
import { getBuilding } from '../../api/asset'
import { energyByBuilding, energyByFloor } from '../../api/energy'
import { go } from '../../bus'
import Chart, { C } from '../../components/Chart'
import Icon from '../../components/Icon'
import { Card, Empty, ErrorBox, Loading, Mini, Seg, StatusTag } from '../../components/base'
import { dateTime, num, text } from '../../format'
import Facade from './Facade'
import Slabs from './Slabs'
import { useLive } from './live'

export default function Building({ building }) {
  const { data, error, reload } = useLive(() => Promise.all([getBuilding(building.id), energyByFloor({ buildingId: building.id }), energyByBuilding()])
    .then(([b, byFloor, all]) => ({ b, floors: byFloor.items, used: all.items.find((x) => x.buildingId === building.id) })))
  const [view, setView] = useState('photo')
  if (error) return <div className="card"><ErrorBox error={error} onRetry={reload} /></div>
  if (!data) return <Loading on style={{ minHeight: 300 }} />
  const { b, floors, used } = data
  const open = (floorId) => go(`#/twin/${b.id}/${floorId}`)
  return (
    <div className="tw-two">
      <section className="card park-building">
        <div className="card-h">
          <h3>{b.name}</h3>
          <Seg items={[['photo', '园区实景'], ['slabs', '楼层透视']]} value={view} onChange={setView} />
        </div>
        {!b.floors.length ? <Empty text="还没有录入楼层" /> : view === 'photo' ? <Facade building={b} onOpen={open} /> : <Slabs building={b} onOpen={open} />}
      </section>
      <div className="tw-side">
        <Card title="建筑档案">
          <div className="tw-facts">
            <Mini label="用途" value={text(b.usageTypeText)} />
            <Mini label="楼层" value={num(b.floorCount)} unit="层" />
            <Mini label="建筑面积" value={num(b.areaM2)} unit="㎡" />
            <Mini label="设备" value={num(b.deviceCount)} unit="台" />
            {used?.metered ? <Mini label="今日用电" value={num(used.energyKwh)} unit="kWh" /> : <Mini label="今日用电" value="未装表" />}
            <Mini label="离线" value={num(b.offlineCount)} unit="台" />
          </div>
        </Card>
        {b.floors.length > 1 && floors.some((f) => f.metered) && <Usage floors={b.floors} items={floors} />}
        <Card title="没归档的告警" bodyStyle={{ overflow: 'auto' }}>
          {!b.events.length ? <Empty icon="ShieldCheck" text="没有告警" /> : b.events.map((e) => {
            const floor = b.floors.find((f) => f.id === e.floorId)
            const body = (
              <>
                <StatusTag code={e.level} text={e.levelText} />
                <span className="grow">{e.title}<small>{[floor?.name, dateTime(e.occurredAt).slice(5, 16)].filter(Boolean).join(' · ')}</small></span>
                {floor && <Icon name="ChevronRight" size={15} />}
              </>
            )
            return floor
              ? <button key={e.id} className="tw-event" onClick={() => go(`#/twin/${b.id}/${floor.id}${e.deviceId ? '/' + e.deviceId : ''}`)}>{body}</button>
              : <div key={e.id} className="tw-event">{body}</div>
          })}
        </Card>
      </div>
    </div>
  )
}

function Usage({ floors, items }) {
  const option = useMemo(() => {
    const rows = [...floors].sort((a, b) => a.floorNo - b.floorNo).map((f) => ({ f, kwh: items.find((x) => x.floorId === f.id)?.energyKwh ?? null }))
    return {
      animation: false,
      grid: { left: 44, right: 10, top: 26, bottom: 24 },
      tooltip: { ...C.tip, confine: true, valueFormatter: (v) => (v == null ? '没有读数' : num(v, 1) + ' kWh') },
      xAxis: { type: 'category', data: rows.map((r) => r.f.name), ...C.axis },
      yAxis: { type: 'value', name: 'kWh', ...C.axis },
      series: [{
        name: '今日用电', type: 'bar', barWidth: '46%', barMaxWidth: 34,
        label: { show: true, position: 'top', color: '#36596a', fontSize: 11, formatter: (p) => (p.value == null ? '' : num(p.value, p.value < 10 ? 1 : 0)) },
        data: rows.map((r) => ({ value: r.kwh == null ? null : Number(r.kwh), itemStyle: { color: r.f.openEventCount ? C.orange : C.sg2, borderRadius: [3, 3, 0, 0] } })),
      }],
    }
  }, [floors, items])
  return (
    <Card title="今日分层用电">
      {items.some((x) => x.energyKwh != null) ? <div style={{ height: 170 }}><Chart option={option} /></div> : <Empty />}
    </Card>
  )
}
