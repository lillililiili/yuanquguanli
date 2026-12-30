// M06 能源管理
import { del, get, post, put } from './request'

export const energySummary = (date) => get('/energy/summary', { date })
export const energyLoadCurve = (date) => get('/energy/load-curve', { date })
/** 每天最高负荷，不含 endDate 那天 */
export const energyLoadDaily = (params) => get('/energy/load-daily', params)
export const energyByCategory = (params) => get('/energy/by-category', params)
export const energyHourly = (params) => get('/energy/hourly', params)
export const energyByBuilding = (date) => get('/energy/by-building', { date })
export const energyByFloor = (params) => get('/energy/by-floor', params)
export const energyFlow = (date) => get('/energy/flow', { date })
export const carbonDaily = (params) => get('/energy/carbon-daily', params)
export const listStrategies = (params) => get('/energy/strategies', params)
export const adoptStrategy = (id, body, key) => post(`/energy/strategies/${id}/adopt`, body, key)

// 能源参数
export const loadLimits = () => get('/energy/load-limits')
export const addLoadLimit = (body, key) => post('/energy/load-limits', body, key)
export const voidLoadLimit = (id, key) => post(`/energy/load-limits/${id}/void`, undefined, key)
export const carbonFactors = () => get('/energy/carbon-factors')
export const addCarbonFactor = (body, key) => post('/energy/carbon-factors', body, key)
export const carbonTargets = () => get('/energy/carbon-targets')
export const setCarbonTarget = (body, key) => post('/energy/carbon-targets', body, key)
export const listMeters = (params, signal) => get('/energy/meters', params, signal)
export const meterPoints = (params) => get('/energy/meter-points', params)
export const saveMeter = (id, body, key) => (id ? put('/energy/meters/' + id, body) : post('/energy/meters', body, key))
export const deleteMeter = (id) => del('/energy/meters/' + id)
