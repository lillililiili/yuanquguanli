// M09 通行
import { get, post, download } from './request'

export const accessSummary = (signal) => get('/access/summary', null, signal)
export const accessHourly = (params, signal) => get('/access/hourly', params, signal)
export const listGates = (signal) => get('/access/gates', null, signal)
export const listRecords = (params, signal) => get('/access/records', params, signal)
export const exportRecords = (params) => download('/access/records/export', params)
export const registerPassage = (body, key) => post('/access/records/manual', body, key)
export const searchAccess = (keyword, signal) => get('/access/search', { keyword }, signal)
export const parkingSpaces = (signal) => get('/parking/spaces', null, signal)

export const listBookings = (params, signal) => get('/visitor-bookings', params, signal)
export const bookingCounts = (params, signal) => get('/visitor-bookings/counts', params, signal)
export const getBooking = (id, signal) => get('/visitor-bookings/' + id, null, signal)
export const bookingHosts = (signal) => get('/visitor-bookings/hosts', null, signal)
export const createBooking = (body, key) => post('/visitor-bookings', body, key)
export const approveBooking = (id, needParking) => post(`/visitor-bookings/${id}/approve`, { needParking })
export const rejectBooking = (id, reason) => post(`/visitor-bookings/${id}/reject`, { reason })
export const renewQrCode = (id) => post(`/visitor-bookings/${id}/qr-code`)
export const exportBookings = (params) => download('/visitor-bookings/export', params)
