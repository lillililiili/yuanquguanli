import { expect, test } from 'vitest'
import { codecsOf, headLength } from './live'

const bytes = (...parts) => Uint8Array.from(parts.flatMap((p) => (typeof p === 'string' ? [...p].map((c) => c.charCodeAt(0)) : p)))

test('说明部分没到齐先等着', () => {
  const full = bytes([0, 0, 0, 8], 'ftyp', [0, 0, 0, 12], 'moov', [1, 2, 3, 4], [0, 0])
  expect(headLength(full)).toBe(20)
  expect(headLength(full.slice(0, 18))).toBe(0)
  expect(headLength(full.slice(0, 5))).toBe(0)
})

test('认出 H.264、H.265 和有没有声音', () => {
  expect(codecsOf(bytes('avcC', [1, 0x64, 0, 0x1f]))).toBe('video/mp4; codecs="avc1.64001f"')
  expect(codecsOf(bytes('avcC', [1, 0x42, 0xc0, 0x1e], 'mp4a'))).toBe('video/mp4; codecs="avc1.42c01e,mp4a.40.2"')
  expect(codecsOf(bytes('hvc1', 'hvcC', [1, 1, 0x60, 0, 0, 0, 0xb0, 0, 0, 0, 0, 0, 93]))).toBe('video/mp4; codecs="hvc1.1.6.L93.B0"')
  expect(codecsOf(bytes('vp09'))).toBeNull()
})
