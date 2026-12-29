// M04 事件
import { del, download, get, post, put } from './request'

export const listEvents = (params, signal) => get('/events', params, signal)
export const countEvents = (params, signal) => get('/events/counts', params, signal)
export const getEvent = (id, signal) => get('/events/' + id, undefined, signal)
/** 可以通知、可以派单的人。canHandle 为真的才能派单 */
export const eventPeople = () => get('/events/people')
export const analyzeEvent = (id, body) => post(`/events/${id}/analysis`, body)
export const notifyEvent = (id, body) => post(`/events/${id}/notify`, body)
export const dispatchEvent = (id, body, key) => post(`/events/${id}/dispatch`, body, key)
export const reviewEvent = (id, body) => post(`/events/${id}/review`, body)
export const archiveEvent = (id, body) => post(`/events/${id}/archive`, body)
export const falseAlarm = (id, body) => post(`/events/${id}/false-alarm`, body)
export const createEvent = (body, key) => post('/events', body, key)
export const exportEvents = (params) => download('/events/export', params)
export const downloadPackage = (id) => download(`/events/${id}/package`)

export const listNotifications = (params) => get('/notifications', params)
/** 不传 ids 就是全部已读 */
export const readNotifications = (ids) => put('/notifications/read', { ids })

export const listRules = (params, signal) => get('/event-rules', params, signal)
/** 各类设备有哪些测点 */
export const rulePoints = () => get('/event-rules/points')
export const saveRule = (id, body, key) => (id ? put('/event-rules/' + id, body) : post('/event-rules', body, key))
export const deleteRule = (id) => del('/event-rules/' + id)

// 选位置用，接口归 M02
export const listBuildings = () => get('/buildings')
export const getBuilding = (id) => get('/buildings/' + id)
export const getFloor = (id) => get('/floors/' + id)
