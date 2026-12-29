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
