import lane from '../assets/cn-lane.mp4'
import gate from '../assets/cn-gate.mp4'
import fence from '../assets/cn-fence.mp4'
import road from '../assets/cn-road.mp4'
import boulevard from '../assets/cn-boulevard.mp4'
import room from '../assets/cn-control.jpg'
import current from '../assets/cn-current.jpg'
import tx1 from '../assets/cn-tx1.jpg'
import tx2 from '../assets/cn-tx2.jpg'
import detections from './detections.json'
import { CAMERAS } from './park'

const shanghai=['victor lee','https://www.pexels.com/video/shanghai-cars-street-with-trees-15753545/']
const shenzhen=['Allen Ling','https://www.pexels.com/video/shenzhen-chegongmiao-in-heavy-rain-18119259/']
const meter=['Ziyuan Zhang 等，2021','https://doi.org/10.3390/act10080170']
const power=['Ziquan Liu 和 Huifang Wang，2018','https://doi.org/10.3390/en11123496']
export const parkCredits = {
  lane:['深圳 · 停车场出入口',...shenzhen],
  gate:['上海 · 人行通道',...shanghai],
  room:['内蒙古固阳 · 直流屏仪表',...meter],
  fence:['深圳 · 路口全景',...shenzhen],
  road:['上海 · 主干道',...shanghai],
  boulevard:['深圳 · 车行通道','深 劉','https://www.pexels.com/video/vehicles-passing-by-5127938/'],
  current:['内蒙古固阳 · 三相电流表',...meter],
  tx1:['变电站 · 1 号主变',...power],
  tx2:['变电站 · 2 号主变',...power],
}
// 照片框均为人工核对的标注，和逐帧运行 YOLOX 得到的人车检测结果分开存放。
const regions = {
  room:[[98,65,167,315,'电池电流'],[312,115,171,316,'控母电流'],[533,171,170,324,'整流电压'],[753,219,181,334,'控母电压']],
  current:[[431,265,315,531,'三相电流表']],
  tx1:[[120,108,550,610,'1 号主变']],
  tx2:[[173,121,655,742,'2 号主变']],
}
const files = {lane,gate,room,fence,road,boulevard,current,tx1,tx2}
const refs = { carGate:'lane', door:'gate', corridor:'gate', kitchen:'gate', lobby:'gate', lab:'current', battery:'room' }
export function footage(scene) {
  const key=refs[scene] || scene
  return {
    key, src:files[key], still:!!regions[key], reference:!!refs[scene],
    frames:detections[key], regions:regions[key], credit:parkCredits[key] || [],
  }
}
const find = key=>CAMERAS.find(c=>c.scene===key)
const extra = (id,scene,algo)=>({ id,scene,name:parkCredits[scene][0].split(' · ')[1],algo:[algo] })
export const monitoringWall=[
  find('lane'), find('gate'), {...find('room'), name:'控制室 · 直流屏',algo:['仪表定位']},
  extra('CAM-HV-02','current','仪表定位'), find('fence'), extra('CAM-TX-02','tx2','主变定位'),
  extra('CAM-RD-01','road','车辆检测'), extra('CAM-TX-01','tx1','主变定位'), extra('CAM-RD-02','boulevard','车辆检测'),
]
