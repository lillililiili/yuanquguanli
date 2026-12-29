// P03 园区：左边地图，右边每栋楼的情况
import { buildingStatus } from '../../api/asset'
import { energyByBuilding } from '../../api/energy'
import { go } from '../../bus'
import CampusMap from '../../components/CampusMap'
import { Card, Empty, ErrorBox, Loading } from '../../components/base'
import Icon from '../../components/Icon'
import { num } from '../../format'
import { useLive } from './live'
import { buildingIcon } from './look'

const open = (b) => go('#/twin/' + b.id)

export default function Park({ buildings }) {
  const { data, error, reload } = useLive(() => Promise.all([buildingStatus(), energyByBuilding()]).then(([s, e]) => ({
    status: new Map(s.items.map((x) => [x.buildingId, x])), energy: new Map(e.items.map((x) => [x.buildingId, x])),
  })))
  return (
    <div className="tw-park">
      <div className="card tw-map"><CampusMap twin onSelect={open} /></div>
      <Card title="建筑运行一览" bodyStyle={{ overflow: 'auto' }}>
        {error ? <ErrorBox error={error} onRetry={reload} /> : (
          <Loading on={!data} style={{ minHeight: 160 }}>
            {data && !buildings.length && <Empty text="还没有楼栋" />}
            {data && buildings.map((b) => {
              const s = data.status.get(b.id)
              const used = data.energy.get(b.id)
              return (
                <button key={b.id} className="tw-building" onClick={() => open(b)}>
                  <span className="ic"><Icon name={buildingIcon(b)} size={18} /></span>
                  <span className="grow">
                    <b>{b.name}{s?.openEventCount > 0 && <span className={'tag l-' + s.topLevelText}>{s.openEventCount} 条告警</span>}</b>
                    <small>{[`${num(b.floorCount)} 层`, b.areaM2 != null && `${num(b.areaM2)} ㎡`, `${num(s?.deviceCount)} 台设备`, s?.offlineCount > 0 && `${s.offlineCount} 台离线`].filter(Boolean).join(' · ')}</small>
                  </span>
                  <span className="tw-used">
                    {used?.metered ? <><b className="num">{num(used.energyKwh)}</b> kWh<small>今日用电</small></> : <small>未装表</small>}
                  </span>
                </button>
              )
            })}
          </Loading>
        )}
      </Card>
    </div>
  )
}
