// M01 账号与系统
import { get, post, put, del, download } from './request'

export const login = (body) => post('/auth/login', body)
export const logout = () => post('/auth/logout')
export const me = () => get('/auth/me')
export const changePassword = (body) => put('/auth/password', body)

export const listDepartments = (params, signal) => get('/departments', params, signal)
export const departmentOptions = () => get('/departments/options')
export const saveDepartment = (id, body, key) =>
  id ? put('/departments/' + id, body) : post('/departments', body, key)
export const deleteDepartment = (id) => del('/departments/' + id)
export const exportDepartments = (params) => download('/departments/export', params)

export const listRoles = () => get('/roles')
export const permissionOptions = () => get('/roles/permission-options')
export const saveRolePermissions = (code, permissions, oldPermissions) =>
  put(`/roles/${code}/permissions`, { permissions, oldPermissions })

export const listUsers = (params, signal) => get('/users', params, signal)
export const saveUser = (id, body) => (id ? put('/users/' + id, body) : post('/users', body))
export const setUserStatus = (id, status) => put(`/users/${id}/status`, { status })
export const resetUserPassword = (id) => post(`/users/${id}/reset-password`)
export const exportUsers = (params) => download('/users/export', params)
/** 选人下拉框。params: { permission, keyword } */
export const userOptions = (params) => get('/users/options', params)

export const listOperationLogs = (params, signal) => get('/operation-logs', params, signal)
export const logModules = () => get('/operation-logs/modules')
export const exportOperationLogs = (params) => download('/operation-logs/export', params)

export const getSettings = () => get('/settings')
export const saveSettings = (body) => put('/settings', body)
/** 园区名称，登录了就能取 */
export const basicSettings = () => get('/settings/basic')
