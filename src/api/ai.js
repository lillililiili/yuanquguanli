// M10 智能分析
import { get, post, put, del } from './request'

export const listModels = (params, signal) => get('/ai/models', params, signal)
export const saveModel = (id, body, key) => (id ? put('/ai/models/' + id, body) : post('/ai/models', body, key))
export const deleteModel = (id) => del('/ai/models/' + id)
export const testModel = (id) => post(`/ai/models/${id}/test`)
export const enableModel = (id) => post(`/ai/models/${id}/enable`)
export const disableModel = (id) => post(`/ai/models/${id}/disable`)
export const listEvaluations = (id) => get(`/ai/models/${id}/evaluations`)
export const saveEvaluation = (id, body, key) => post(`/ai/models/${id}/evaluations`, body, key)
