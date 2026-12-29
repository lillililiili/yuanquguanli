// 页头上的“大屏”按钮。带上现在的地址，大屏里点“返回平台”就回到这一页
import Icon from '../../components/Icon'
import { go } from '../../bus'

export const meta = { order: 5, need: 'home:view' }

export default function OpenScreen() {
  return (
    <button className="open-park-screen" title="园区大屏" onClick={() => go('#/screen/' + location.hash.replace(/^#\/?/, '').split('?')[0])}>
      <Icon name="Monitor" size={16} />
      <span>大屏</span>
    </button>
  )
}
