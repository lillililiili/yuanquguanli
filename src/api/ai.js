// M10 智能分析
import { get, post, postStream, put, del, download } from './request'

export const listModels = (params, signal) => get('/ai/models', params, signal)
export const saveModel = (id, body, key) => (id ? put('/ai/models/' + id, body) : post('/ai/models', body, key))
export const deleteModel = (id) => del('/ai/models/' + id)
export const testModel = (id) => post(`/ai/models/${id}/test`)
export const enableModel = (id) => post(`/ai/models/${id}/enable`)
export const disableModel = (id) => post(`/ai/models/${id}/disable`)
export const listEvaluations = (id) => get(`/ai/models/${id}/evaluations`)
export const saveEvaluation = (id, body, key) => post(`/ai/models/${id}/evaluations`, body, key)

// 助手和日报
export const chatStatus = () => get('/ai/chat/status')
export const listChats = (params) => get('/ai/chat/sessions', params)
export const getChat = (id) => get('/ai/chat/sessions/' + id)
export const deleteChat = (id) => del('/ai/chat/sessions/' + id)
export const askAi = (body, onEvent, signal) => postStream('/ai/chat/messages', body, onEvent, signal)
export const stopAi = () => post('/ai/chat/stop')
export const listReports = (params) => get('/reports', params)
export const createReport = (body, key) => post('/reports', body, key)
export const exportReport = (id) => download(`/reports/${id}/export`)

/** 事件研判草稿，只填进表单，点保存才算数 */
export const draftAnalysis = (id) => post(`/ai/events/${id}/analysis-draft`)
