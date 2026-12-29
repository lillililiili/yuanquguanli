import { useLive as live } from '../../components/live'

/** 每 30 秒取一次，设备或事件有变化提前取 */
export const useLive = (loader) => live(loader, { ms: 30_000, topics: 'device event' })
