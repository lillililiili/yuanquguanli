import { listCameras } from '../../api/security'
import { Card, ErrorBox, Loading } from '../../components/base'
import { can, useSession } from '../../session'
import { useLoad } from '../power/useLoad'
import { Tile } from '../security/camera'
import '../security/security.css'

/** 这里有摄像机就放它的实时画面，点开放大 */
export default function Picture({ devices }) {
  const { permissions } = useSession()
  const camera = devices.find((d) => d.category === 'CAMERA')
  if (!camera || !can(permissions, 'security:view')) return null
  return <Live key={camera.id} device={camera} />
}

function Live({ device }) {
  const { data, error, reload } = useLoad(() => listCameras({ keyword: device.assetNo, pageSize: 20 }), [device.id])
  const camera = data?.items.find((c) => c.deviceId === device.id)
  if (data && !camera) return null
  return (
    <Card title="点位影像" className="tw-picture">
      {error ? <ErrorBox error={error} onRetry={reload} /> : !camera ? <Loading on style={{ minHeight: 120 }} /> : <Tile camera={camera} />}
    </Card>
  )
}
