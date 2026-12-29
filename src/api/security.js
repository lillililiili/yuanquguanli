// M08 安防
import { get, post, put, download } from './request'

export const securitySummary = (signal) => get('/security/summary', null, signal)
export const listCameras = (params, signal) => get('/cameras', params, signal)
export const getCamera = (id, signal) => get('/cameras/' + id, null, signal)
/** 返回 5 分钟内能开始播放的地址，同时记下谁在看 */
export const playCamera = (id, eventId) => post(`/cameras/${id}/play`, { viewType: 'LIVE', eventId })
export const takeSnapshot = (id) => post(`/cameras/${id}/snapshot`)
export const listAlgorithms = (signal) => get('/algorithms', null, signal)
export const updateAlgorithm = (id, body) => put('/algorithms/' + id, body)
export const listRecognitions = (params, signal) => get('/recognitions', params, signal)
export const reviewRecognition = (id, reviewResult) => put(`/recognitions/${id}/review`, { reviewResult })
export const exportRecognitions = (params) => download('/recognitions/export', params)
export const listZones = (signal) => get('/perimeter-zones', null, signal)
// 选楼栋用，接口归 M02
export const listBuildings = (signal) => get('/buildings', null, signal)
