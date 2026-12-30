// M02 空间与台账
import { del, download, get, post, postForm, put } from './request'

export const listBuildings = () => get('/buildings')
/** 每栋楼的设备数、离线数、没归档的事件数 */
export const buildingStatus = () => get('/buildings/status')
export const getBuilding = (id, signal) => get('/buildings/' + id, undefined, signal)
export const getFloor = (id, signal) => get('/floors/' + id, undefined, signal)

export const listDevices = (params, signal) => get('/devices', params, signal)
export const exportDevices = (params) => download('/devices/export', params)
export const deviceStats = () => get('/devices/stats')
/** 每种设备各有多少台 */
export const deviceStatsByCategory = () => get('/devices/stats/by-category')
export const keyDevices = () => get('/devices/key')
export const deviceCategories = () => get('/devices/categories')
export const getDevice = (id, signal) => get('/devices/' + id, undefined, signal)
export const saveDevice = (id, body, key) => (id ? put('/devices/' + id, body) : post('/devices', body, key))
export const deleteDevice = (id) => del('/devices/' + id)
export const devicePoints = (id) => get(`/devices/${id}/points`)
export const saveDevicePoints = (id, points) => put(`/devices/${id}/points`, { points })
export const importTemplate = () => download('/devices/import-template')
export const importDevices = (file, dryRun) => {
  const form = new FormData()
  form.append('file', file)
  form.append('dryRun', dryRun)
  return postForm('/devices/import', form)
}
