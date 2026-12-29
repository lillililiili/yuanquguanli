// M04 事件
import { get, post } from './request'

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

// 选位置用，接口归 M02
export const listBuildings = () => get('/buildings')
export const getBuilding = (id) => get('/buildings/' + id)
export const getFloor = (id) => get('/floors/' + id)
