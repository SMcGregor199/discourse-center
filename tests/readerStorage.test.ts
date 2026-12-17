import { describe, expect, it, vi } from 'vitest'
import { listAssets, restore } from '../src/lib/readerStorage'
import { dimensions, incompleteFrame, maxBytes, originalBytes } from '../src/lib/pdfReader'

vi.mock('pdfjs-dist', () => ({}))

describe('local reading limits', () => {
  it('clamps a stale page, offset and zoom to safe values', () => {
    expect(restore({ index: 48, offset: -2, zoom: 7 }, 3)).toEqual({ index: 2, offset: 0, zoom: 4 })
    expect(restore({ index: NaN, offset: Infinity, zoom: NaN }, 2))
      .toEqual({ index: 0, offset: 0, zoom: 'width' })
    expect(restore({ index: 1, offset: .7, zoom: 'page' }, 2)).toEqual({ index: 1, offset: .7, zoom: 'page' })
  })
  it('limits high-density canvases and rejects unreasonable dimensions', () => {
    const size = dimensions(1000, 2000, 2, 3)
    expect(size.width * size.height).toBeLessThanOrEqual(16_000_000)
    expect(() => dimensions(5000, 5000, 1, 1)).toThrow(/canvas limit/)
    expect(() => dimensions(Infinity, 1, 1, 1)).toThrow()
  })
  it('rejects empty and too-large files before reading them', async () => {
    for (const size of [0, maxBytes + 1]) {
      await expect(originalBytes({ size } as Blob)).rejects.toThrow(/50 MiB/)
    }
  })
  it('treats an aborted PDF.js stream or missing decoded image as incomplete', () => {
    expect(incompleteFrame({ stream: 5 })).toBe(true)
    expect(incompleteFrame({ action: 'obj', data: ['id', 1, 'Image', null] })).toBe(true)
    expect(incompleteFrame({ action: 'commonobj', data: ['id', 'Image', null] })).toBe(true)
    expect(incompleteFrame({ stream: 4 })).toBe(false)
    expect(incompleteFrame({ action: 'obj', data: ['id', 1, 'Image', {}] })).toBe(false)
  })
  it('rejects denied IndexedDB access without using localStorage', async () => {
    const before = JSON.stringify(localStorage)
    vi.stubGlobal('indexedDB', { open() { throw new Error('denied') } })
    try {
      await expect(listAssets()).rejects.toThrow('denied')
      expect(JSON.stringify(localStorage)).toBe(before)
    } finally { vi.unstubAllGlobals() }
  })
})
