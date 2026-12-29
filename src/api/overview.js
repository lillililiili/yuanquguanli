// M11 总览。能耗、供配电、通行的数直接找各模块要
import { get } from './request'

export const overviewHome = () => get('/overview/home')
/** 园区图上每栋楼的位置、没归档的事件、摄像机和消防设备等数量 */
export const overviewMap = () => get('/overview/map')
