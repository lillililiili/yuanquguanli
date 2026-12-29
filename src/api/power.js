// M07 供配电
import { get, post } from './request'

export const powerSummary = () => get('/power/summary')
export const powerTopology = () => get('/power/topology')
export const powerRealtime = () => get('/power/realtime')
export const powerCurve = (date) => get('/power/curve', { date })
export const transformerHours = (nodeId, params) => get(`/power/transformers/${nodeId}/hourly`, params)
export const powerQuality = (nodeId) => get('/power/quality', { nodeId })
export const listStoragePlans = (params) => get('/power/storage-plans', params)
export const createStoragePlan = (body, key) => post('/power/storage-plans', body, key)
export const confirmStoragePlan = (id, key) => post(`/power/storage-plans/${id}/confirm`, {}, key)
export const cancelStoragePlan = (id, body, key) => post(`/power/storage-plans/${id}/cancel`, body, key)
