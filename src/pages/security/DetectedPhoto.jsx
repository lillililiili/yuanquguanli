import './detected-photo.css'

/** 识别抓拍图，画出识别到的位置。box 是左、上、宽、高，占图的比例 0～1 */
export default function DetectedPhoto({ url, box, cameraName }) {
  const [left, top, width, height] = (box || []).map((x) => x * 100 + '%')
  return (
    <div className="sec-photo">
      <img src={url} alt={cameraName + '的抓拍'} />
      {box && <i style={{ left, top, width, height }} />}
    </div>
  )
}
