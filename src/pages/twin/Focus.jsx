import Icon from '../../components/Icon'

// 坐标均相对 2361 × 1815 的航拍原图。轮廓沿可见楼体描绘，键是楼栋编码。
// pin 是在楼顶的引线端点，span 决定视野宽度，outline 与照片始终共用缩放和平移。
const footprints = {
  B1: {
    pin: [1265, 1005],
    span: 1190,
    outline: [
      [1119, 963],
      [1427, 963],
      [1436, 1006],
      [1432, 1364],
      [1201, 1365],
      [1196, 1446],
      [997, 1446],
      [993, 1360],
      [1045, 1164],
      [1106, 1154],
      [1104, 1001],
    ],
  },
  B2: {
    pin: [392, 955],
    span: 980,
    outline: [
      [198, 988],
      [242, 968],
      [289, 968],
      [289, 942],
      [318, 921],
      [598, 921],
      [602, 1005],
      [577, 1023],
      [543, 1023],
      [543, 1049],
      [518, 1074],
      [204, 1074],
    ],
  },
  B3: {
    pin: [1032, 815],
    span: 760,
    outline: [
      [936, 808],
      [974, 791],
      [974, 777],
      [1123, 776],
      [1142, 782],
      [1142, 799],
      [1120, 804],
      [1120, 848],
      [1070, 865],
      [936, 851],
    ],
  },
  B4: {
    pin: [611, 1230],
    span: 1170,
    outline: [[46,1188],[826,1193],[847,1209],[843,1311],[795,1334],[796,1308],
              [751,1285],[518,1286],[540,1264],[528,1240],[344,1239],[326,1285],[24,1282],[26,1206]],
  },
  B5: {
    pin: [333, 1320],
    span: 1060,
    outline: [[181,1286],[750,1292],[796,1306],[796,1422],[743,1447],
              [167,1436],[163,1322]],
  },
  P1: {
    pin: [697, 979],
    span: 480,
    outline: [[675,975],[686,971],[720,975],[718,996],[674,990]],
  },
  E1: {
    pin: [1051, 1144],
    span: 640,
    outline: [[1000,1145],[1107,1114],[1107,1152],[1057,1170],[1042,1216],[1034,1214],[1034,1193],[1000,1179]],
  },
}

/** 航拍图上有没有标过这栋楼 */
export const hasFootprint = (code) => code in footprints

// 只显示照片里生产办公区这一块
const campusView = { width: 1620, top: 700, height: 1115, sourceWidth: 2361, sourceHeight: 1815 }
const clamp = (v, min, max) => Math.max(min, Math.min(v, max))
export function buildingFrame(id, width, height) {
  const { span, outline, pin } = footprints[id]
  const xs = outline.map(([x]) => x),
    ys = outline.map(([, y]) => y)
  const xMin = Math.min(...xs),
    xMax = Math.max(...xs),
    yMin = Math.min(...ys),
    yMax = Math.max(...ys)
  const hasRightMenu = (xMin + xMax) / 2 < 850
  const imageScale = Math.max(width / campusView.width, height / campusView.height)
  const scale = Math.max(imageScale, Math.min(width / span, (height - 158) / (yMax - yMin)))
  const tx = clamp(width * (hasRightMenu ? 0.365 : 0.62) - ((xMax + xMin) / 2) * scale, width - campusView.width * scale, 0)
  const ty = clamp(height * 0.55 - ((yMax + yMin) / 2) * scale, height - campusView.sourceHeight * scale, -campusView.top * scale)
  const x = tx + pin[0] * scale,
    y = ty + pin[1] * scale
  return { scale, tx, ty, x, y, outline, hasRightMenu }
}

export default function Focus({ building, frame, icon }) {
  const { tx, ty, scale, outline, x, y } = frame
  if (!scale) return null
  const points = outline.map(([px, py]) => [tx + px * scale, ty + py * scale].join(',')).join(' ')
  const stem = Math.min(64, Math.max(8, y - 62))
  return (
    <div className="building-focus" data-building-focus={building.id}>
      <svg width="100%" height="100%" aria-hidden="true">
        <defs>
          <mask id="outside-building" maskUnits="userSpaceOnUse" x="0" y="0" width="100%" height="100%">
            <rect width="100%" height="100%" fill="white" />
            <polygon points={points} fill="black" />
          </mask>
        </defs>
        <rect width="100%" height="100%" fill="#032636" opacity=".2" mask="url(#outside-building)" />
        <polygon points={points} className="building-outline-halo" />
        <polygon points={points} className="building-outline" />
      </svg>
      <div className="building-pin" style={{ left: x, top: y, '--stem-height': stem + 'px' }}>
        <span className="building-pin-label">
          <Icon name={icon} size={21} />
          {building.name}
        </span>
        <span className="building-pin-line" />
        <span className="building-pin-point" />
      </div>
    </div>
  )
}
