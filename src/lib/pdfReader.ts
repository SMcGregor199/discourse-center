import { AnnotationMode, getDocument, PDFWorker, TextLayer, type PDFDocumentProxy } from 'pdfjs-dist'
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url'
import type { Position } from './readerStorage'

export const maxBytes = 50 * 1024 * 1024
export const timeoutMs = 30_000

export class ReaderError extends Error {}

export async function originalBytes(file: Blob) {
  if (!file.size || file.size > maxBytes) throw new ReaderError('Choose a nonempty PDF up to 50 MiB.')
  if (await file.slice(0, 5).text() !== '%PDF-') throw new ReaderError('This file lacks a PDF header.')
  return new Uint8Array(await file.arrayBuffer())
}

// PDF.js 6.5.438 may resolve render.promise after a failed operator stream.
// Recheck StreamKind.ERROR and image message shapes on any version change.
export function incompleteFrame(message: { stream?: number, action?: string, data?: unknown[] }) {
  const { stream, action, data } = message
  return stream === 5 ||
    (action === 'obj' && data?.[2] === 'Image' && data[3] === null) ||
    (action === 'commonobj' && data?.[1] === 'Image' && data[2] === null)
}

export async function openPdf(data: Uint8Array, signal: AbortSignal, failed: (error: ReaderError) => void) {
  signal.throwIfAborted()
  const base = new URL(import.meta.env.DEV ? '/node_modules/pdfjs-dist/' : '/pdf/', location.origin).href
  const port = new Worker(workerUrl, { type: 'module' })
  port.onerror = port.onmessageerror = () => failed(new ReaderError('The local PDF worker failed. Close and retry.'))
  port.addEventListener('message', event => {
    if (incompleteFrame(event.data)) {
      failed(new ReaderError('Incomplete PDF rendering. Check for damaged data or images over 32 megapixels.'))
    }
  }, { signal })
  const worker = PDFWorker.create({ port })
  const release = () => { worker.destroy(); port.terminate() }
  const task = (() => {
    try {
      return getDocument({
        data, worker, disableWorkerRendering: true, stopAtErrors: true, enableXfa: false, verbosity: 0,
        maxImageSize: 32_000_000, canvasMaxAreaInBytes: 64_000_000,
        cMapUrl: base + 'cmaps/', standardFontDataUrl: base + 'standard_fonts/',
        wasmUrl: base + 'wasm/', iccUrl: base + 'iccs/',
      })
    } catch (error) {
      release()
      throw error
    }
  })()
  signal.addEventListener('abort', () => {
    port.onerror = port.onmessageerror = null
    // A stalled parser might never acknowledge the destroy request.
    const limit = setTimeout(release, 250)
    void task.destroy().catch(() => {}).finally(() => { clearTimeout(limit); release() })
  }, { once: true })
  const pdf = await task.promise.catch(error => {
    if (error.name === 'PasswordException') throw new ReaderError('Password-protected PDFs are unsupported.')
    throw error
  })
  if (!pdf.numPages || pdf.numPages > 300) throw new ReaderError('Choose a PDF with 1–300 pages.')
  const labels = await pdf.getPageLabels()
  return { pdf, labels }
}

export function dimensions(width: number, height: number, scale: number, density: number) {
  const w = width * scale
  const h = height * scale
  if (!(w > 0 && h > 0 && Math.max(w, h) <= 16000 && w * h <= 16_000_000)) {
    throw new ReaderError('This page exceeds the canvas limit. Try a smaller window.')
  }
  const ratio = Math.min(density, 16000 / Math.max(w, h), Math.sqrt(16_000_000 / (w * h)))
  return { width: Math.floor(w * ratio), height: Math.floor(h * ratio), ratio }
}

export async function drawPage(pdf: PDFDocumentProxy, position: Position, host: HTMLElement,
  area: HTMLElement, signal: AbortSignal) {
  const page = await pdf.getPage(position.index + 1)
  signal.throwIfAborted()
  const natural = page.getViewport({ scale: 1 })
  const fit = (area.clientWidth - 32) / natural.width
  const scale = position.zoom === 'width' ? fit : position.zoom === 'page'
    ? Math.min(fit, (area.clientHeight - 32) / natural.height) : position.zoom
  const size = dimensions(natural.width, natural.height, scale, window.devicePixelRatio)
  const viewport = page.getViewport({ scale })
  const canvas = document.createElement('canvas')
  canvas.width = size.width
  canvas.height = size.height
  canvas.setAttribute('aria-hidden', 'true')
  const container = document.createElement('div')
  container.className = 'textLayer'
  host.style.width = viewport.width + 'px'
  host.style.height = viewport.height + 'px'
  host.style.setProperty('--total-scale-factor', String(scale * viewport.userUnit))
  host.replaceChildren(canvas, container)
  let layer: TextLayer | undefined
  const render = page.render({
    canvas, viewport, annotationMode: AnnotationMode.DISABLE,
    transform: [size.ratio, 0, 0, size.ratio, 0, 0],
  })
  signal.addEventListener('abort', () => {
    render.cancel()
    layer?.cancel()
    canvas.width = canvas.height = 0
    canvas.remove()
    container.remove()
    page.cleanup()
  }, { once: true })
  await render.promise
  signal.throwIfAborted()
  try {
    layer = new TextLayer({ container, viewport, textContentSource: page.streamTextContent() })
    await layer.render()
    if (container.textContent?.trim()) return { scale, warning: '' }
  } catch {
    signal.throwIfAborted()
    container.replaceChildren()
  }
  canvas.setAttribute('role', 'img')
  canvas.removeAttribute('aria-hidden')
  canvas.setAttribute('aria-label', 'PDF page without selectable text')
  return { scale, warning: 'Text selection unavailable on this page.' }
}
