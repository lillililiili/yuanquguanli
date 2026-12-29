// M05 工单
import { del, download, get, post, put } from './request'

export const listOrders = (params, signal) => get('/work-orders', params, signal)
export const countOrders = (params, signal) => get('/work-orders/counts', params, signal)
/** 能派单的人，连同手上几单、今天完成几单 */
export const orderTeam = (signal) => get('/work-orders/team', undefined, signal)
export const getOrder = (id, signal) => get('/work-orders/' + id, undefined, signal)
export const exportOrders = (params) => download('/work-orders/export', params)
export const createOrder = (body, key) => post('/work-orders', body, key)
export const reassignOrder = (id, body) => post(`/work-orders/${id}/reassign`, body)
export const closeOrder = (id, body) => post(`/work-orders/${id}/close`, body)

export const listPlans = (params, signal) => get('/maintenance-plans', params, signal)
export const savePlan = (id, body, key) => (id ? put('/maintenance-plans/' + id, body) : post('/maintenance-plans', body, key))
export const deletePlan = (id) => del('/maintenance-plans/' + id)
