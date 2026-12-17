import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter, Routes, Route } from 'react-router-dom'
import PdfReader from '../src/components/PdfReader'
import { createAsset, readAsset, removeAsset, updateAsset } from '../src/lib/readerStorage'
import { drawPage, openPdf } from '../src/lib/pdfReader'

vi.mock('../src/lib/pdfReader', () => ({
  originalBytes: async () => new Uint8Array([1, 2]),
  openPdf: vi.fn(), drawPage: vi.fn(), timeoutMs: 30000, ReaderError: Error,
}))
vi.mock('../src/lib/readerStorage', async importOriginal => ({
  ...await importOriginal<typeof import('../src/lib/readerStorage')>(),
  listAssets: async () => [{ id: 'a', filename: 'Test.pdf', pages: 2, manual: {} }],
  createAsset: vi.fn(), readAsset: vi.fn(), updateAsset: vi.fn(), removeAsset: vi.fn(),
}))

function mount(path = '/reader') {
  render(<MemoryRouter initialEntries={[path]}>
    <Routes><Route path="/reader/:assetId?" element={<PdfReader />} /></Routes>
  </MemoryRouter>)
}

async function choose() {
  fireEvent.change(await screen.findByLabelText('Import local PDF'), {
    target: { files: [new File(['test'], 'Local.pdf')] },
  })
}

beforeEach(() => {
  vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} })
  vi.mocked(openPdf).mockResolvedValue({ pdf: { numPages: 2 } as Awaited<ReturnType<typeof openPdf>>['pdf'], labels: ['i', '181'] })
  vi.mocked(drawPage).mockResolvedValue({ scale: 1, warning: '' })
  vi.mocked(updateAsset).mockResolvedValue(undefined)
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  vi.resetAllMocks()
  vi.useRealTimers()
})

it('does not create a library entry on an incomplete first page', async () => {
  vi.mocked(drawPage).mockRejectedValue(new Error('Incomplete page'))
  mount()
  await choose()
  expect(await screen.findByRole('alert')).toHaveTextContent('Incomplete page')
  expect(createAsset).not.toHaveBeenCalled()
})

it('supports reading after a failed commit and keeps labels separate from PDF numbers', async () => {
  vi.mocked(createAsset).mockRejectedValue(new Error('quota'))
  mount()
  await choose()
  expect(await screen.findByRole('alert')).toHaveTextContent('Session only')
  fireEvent.click(screen.getByText('Next'))
  expect(await screen.findByText(/PDF 2 of 2/)).toHaveTextContent('Document label: 181')
  expect(updateAsset).not.toHaveBeenCalled()
})

it('cancels pending work on exit', async () => {
  vi.mocked(drawPage).mockReturnValue(new Promise(() => {}))
  mount()
  await choose()
  await screen.findByText('Rendering…')
  const signal = vi.mocked(drawPage).mock.calls[0][4]
  fireEvent.click(screen.getByText('Cancel'))
  expect(signal.aborted).toBe(true)
  expect(createAsset).not.toHaveBeenCalled()
})

it('times out an unresponsive open', async () => {
  vi.useFakeTimers()
  vi.mocked(readAsset).mockReturnValue(new Promise(() => {}))
  await act(async () => mount('/reader/missing'))
  await act(async () => vi.advanceTimersByTime(30000))
  expect(screen.getByRole('alert')).toHaveTextContent('30 seconds')
})

it('requires confirmation before local removal', async () => {
  vi.stubGlobal('confirm', vi.fn().mockReturnValueOnce(false).mockReturnValueOnce(true))
  mount()
  const button = await screen.findByText('Remove local copy')
  fireEvent.click(button)
  expect(removeAsset).not.toHaveBeenCalled()
  await act(async () => fireEvent.click(button))
  expect(removeAsset).toHaveBeenCalledWith('a')
  expect(screen.queryByText('Test.pdf')).toBeNull()
})

it('reserves both arrows for native panning whenever the page overflows', async () => {
  vi.mocked(createAsset).mockRejectedValue(new Error("quota"))
  mount()
  await choose()
  const region = await screen.findByRole('region', { name: 'Reading page' })
  await screen.findByText(/PDF 1 of 2/)
  Object.defineProperties(region, {
    clientWidth: { value: 1035 },
    scrollWidth: { value: 1286, configurable: true },
  })
  region.focus()
  for (const scrollLeft of [0, 120, 251]) {
    region.scrollLeft = scrollLeft
    for (const key of ['ArrowLeft', 'ArrowRight']) {
      expect(fireEvent.keyDown(region, { key })).toBe(true)
    }
  }
  expect(drawPage).toHaveBeenCalledTimes(1)
  Object.defineProperty(region, 'scrollWidth', { value: 1035 })
  expect(fireEvent.keyDown(region, { key: 'ArrowRight' })).toBe(false)
  await screen.findByText(/PDF 2 of 2/)
})

it('leaves a saved original and its position alone when rendering on reopen fails', async () => {
  vi.mocked(readAsset).mockResolvedValue({
    asset: { id: 'a', filename: 'Test.pdf', size: 2, pages: 2, manual: {}, imported: '2026-12-17' },
    blob: new Blob(['ab']),
    position: { index: 1, offset: .4, zoom: 'width' },
  })
  vi.mocked(drawPage).mockRejectedValue(new Error('Incomplete rendering'))
  mount('/reader/a')
  expect(await screen.findByRole('alert')).toHaveTextContent('Incomplete rendering')
  expect(readAsset).toHaveBeenCalledWith('a')
  expect(removeAsset).not.toHaveBeenCalled()
  expect(createAsset).not.toHaveBeenCalled()
  expect(updateAsset).not.toHaveBeenCalled()
})
