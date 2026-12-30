// M03 设备接入
import { del, download, get, post, put } from './request'

export const latest = (deviceId) => get(`/devices/${deviceId}/latest`)
/** 最近 24 小时的读数，每小时一行 */
export const exportReadings = (deviceId) => download(`/devices/${deviceId}/readings/export`)
/** params: { startAt, endAt, interval: minute 或 hour } */
export const pointHistory = (pointId, params) => get(`/points/${pointId}/history`, params)
export const listSubsystems = () => get('/subsystems')

export const sendCommand = (deviceId, body, key) => post(`/devices/${deviceId}/commands`, body, key)
export const recentCommands = (deviceId) => get(`/devices/${deviceId}/commands`)

export const listGateways = () => get('/gateways')
export const saveGateway = (id, body) => (id ? put('/gateways/' + id, body) : post('/gateways', body))
export const resetGatewaySecret = (id) => post(`/gateways/${id}/reset-secret`)
export const deleteGateway = (id) => del('/gateways/' + id)
