// P03 园区、P04 楼栋、P05 楼层设备。地址 #/twin/<楼栋>/<楼层>/<设备>
import { listBuildings } from '../../api/asset'
import { go } from '../../bus'
import Icon from '../../components/Icon'
import { Empty, ErrorBox, Loading } from '../../components/base'
import { useLoad } from '../power/useLoad'
import Building from './Building'
import Floor from './Floor'
import Park from './Park'
import './twin.css'

export const meta = { page: 'twin', tab: 'map', name: '数字孪生', order: 10, need: 'twin:view' }

export default function Twin({ params: [buildingId, floorId, deviceId] }) {
  const { data, error, reload } = useLoad(listBuildings)
  const building = data?.find((b) => b.id === buildingId)
  if (error) return <ErrorBox error={error} onRetry={reload} />
  if (!data) return <Loading on style={{ minHeight: 300 }} />
  return (
    <div className="page tw-page">
      <nav className="card tw-crumb" aria-label="位置">
        <Icon name="Box" size={18} color="#0a8f80" />
        <a href="#/twin" aria-current={!building ? 'page' : undefined}>恒源园区</a>
        {building && <><Icon name="ChevronRight" size={14} /><a href={'#/twin/' + building.id} aria-current={!floorId ? 'page' : undefined}>{building.name}</a></>}
        <div>
          {data.map((b) => (
            <button key={b.id} className={'btn sm' + (b === building ? ' pri' : '')} onClick={() => go('#/twin/' + b.id)}>{b.name}</button>
          ))}
        </div>
      </nav>
      {!buildingId ? <Park buildings={data} />
        : !building ? <Empty text="没有这栋楼" />
          : !floorId ? <Building key={building.id} building={building} />
            : <Floor key={floorId} building={building} floorId={floorId} deviceId={deviceId} />}
    </div>
  )
}
