// jsdom lacks Blob.text() and Blob.arrayBuffer().
import { Blob } from 'node:buffer'
import { afterEach, expect, it, vi } from 'vitest'
import { getDocument, PDFWorker } from 'pdfjs-dist'
import { openPdf, originalBytes } from '../src/lib/pdfReader'

vi.mock('pdfjs-dist', () => ({
  getDocument: vi.fn(),
  PDFWorker: { create: vi.fn() },
}))

afterEach(() => {
  vi.unstubAllGlobals()
  vi.resetAllMocks()
  vi.useRealTimers()
})

function workerFixture() {
  class Port extends EventTarget {
    terminate = vi.fn()
  }
  const port = new Port()
  vi.stubGlobal('Worker', class { constructor() { return port } })
  const wrapper = { destroy: vi.fn() }
  const pdf = { numPages: 2, getPageLabels: async () => ['i', '181'] }
  const task = { promise: Promise.resolve(pdf), destroy: vi.fn().mockResolvedValue(undefined) }
  vi.mocked(PDFWorker.create).mockReturnValue(wrapper as unknown as PDFWorker)
  vi.mocked(getDocument).mockReturnValue(task as unknown as ReturnType<typeof getDocument>)
  return { controller: new AbortController(), port, wrapper, pdf, task }
}

it('validates PDF content even when a file claims a PDF MIME type', async () => {
  await expect(originalBytes(new Blob(['plain'], { type: 'application/pdf' }))).rejects.toThrow(/header/)
  const valid = new Blob(['%PDF-1.7'])
  expect(Array.from(await originalBytes(valid))).toEqual([37, 80, 68, 70, 45, 49, 46, 55])
})

it('opens bytes with the owned port and local support paths, then destroys both layers', async () => {
  const { controller, wrapper, port, task } = workerFixture()
  const failed = vi.fn()
  const data = new Uint8Array([1])
  const { labels } = await openPdf(data, controller.signal, failed)
  expect(labels).toEqual(['i', '181'])
  expect(PDFWorker.create).toHaveBeenCalledWith({ port })
  const options = vi.mocked(getDocument).mock.calls[0][0]
  expect(options).toMatchObject({
    data, worker: wrapper, enableXfa: false, stopAtErrors: true, maxImageSize: 32_000_000,
  })
  expect(options).not.toHaveProperty('url')
  for (const key of ['cMapUrl', 'iccUrl', 'wasmUrl', 'standardFontDataUrl']) {
    expect(new URL(Reflect.get(Object(options), key)).origin).toBe(location.origin)
  }
  port.dispatchEvent(new MessageEvent('message', { data: { stream: 5 } }))
  expect(failed).toHaveBeenCalledWith(expect.objectContaining({ message: expect.stringContaining('Incomplete') }))
  controller.abort()
  await vi.waitFor(() => expect(port.terminate).toHaveBeenCalled())
  expect(wrapper.destroy).toHaveBeenCalled()
  expect(task.destroy).toHaveBeenCalled()
})

it('terminates a worker that never acknowledges cancellation', async () => {
  vi.useFakeTimers()
  const { controller, port, task } = workerFixture()
  task.destroy.mockReturnValue(new Promise(() => {}))
  await openPdf(new Uint8Array(), controller.signal, vi.fn())
  controller.abort()
  vi.advanceTimersByTime(250)
  expect(port.terminate).toHaveBeenCalled()
})

it('rejects excessive page counts', async () => {
  const { pdf, controller } = workerFixture()
  pdf.numPages = 301
  await expect(openPdf(new Uint8Array(), controller.signal, vi.fn())).rejects.toThrow(/300 pages/)
  controller.abort()
})
