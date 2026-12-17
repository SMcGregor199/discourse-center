import { useEffect, useEffectEvent, useRef, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { drawPage, openPdf, originalBytes, ReaderError, timeoutMs } from '../lib/pdfReader'
import { createAsset, fields, listAssets, readAsset, removeAsset, restore, updateAsset,
  type Asset, type Position } from '../lib/readerStorage'
import './PdfReader.css'

function Library({ select }: { select: (file: File) => void }) {
  const heading = useRef<HTMLHeadingElement>(null)
  const [items, setItems] = useState<Asset[]>([])
  const [error, setError] = useState('')
  const [editing, setEditing] = useState('')
  useEffect(() => {
    heading.current?.focus()
    listAssets().then(setItems, () => setError('Library unavailable. You can still read a file for this session.'))
  }, [])

  return <section className="shelf">
    <Link to="/">← Dashboard</Link>
    <h1 ref={heading} tabIndex={-1}>Reader</h1>
    <p>Choose a trusted PDF you have permission to read. Up to 50 MiB and 300 pages.</p>
    <p>A copy stays in this browser profile on this site. It can be lost if storage is cleared or evicted.
      Keep your original. Use a private device and a dedicated, non-incognito profile.</p>
    <p>With the page focused, ← and → scroll wide pages or turn pages when the page fits. Previous and Next always turn pages. Forms, links and annotations are disabled.</p>
    <label>Import local PDF
      <input type="file" accept=".pdf,application/pdf" onChange={event => {
        const file = event.target.files?.[0]
        if (file) select(file)
      }} />
    </label>
    {error && <p role="alert">{error}</p>}
    <h2>Saved in this browser</h2>
    {!items.length && !error && <p>No saved PDFs yet.</p>}
    {items.map(item => <article key={item.id}>
      <h3><Link to={'/reader/' + item.id}>{item.manual.Title || item.filename}</Link></h3>
      <p>{item.pages} {item.pages === 1 ? 'page' : 'pages'} · Local file · {new Date(item.imported).toLocaleString()}</p>
      <button aria-expanded={editing === item.id}
        onClick={() => setEditing(editing === item.id ? '' : item.id)}>Details</button>
      <button onClick={async () => {
        if (!confirm('Remove the local copy of “' + item.filename + '”, its details and reading position? Your disk file stays intact.')) return
        try {
          await removeAsset(item.id)
          setItems(current => current.filter(entry => entry.id !== item.id))
        } catch { setError('Removal failed. Refresh to check the library.') }
      }}>Remove local copy</button>
      {editing === item.id && <form onSubmit={async event => {
        event.preventDefault()
        const manual = Object.fromEntries(new FormData(event.currentTarget))
        const changed = { ...item, manual, edited: new Date().toISOString() }
        try {
          await updateAsset(item.id, changed)
          setItems(current => current.map(entry => entry.id === item.id ? changed : entry))
          setEditing('')
        } catch { setError('Details could not be saved. Check browser storage.') }
      }}>
        <p>{item.filename} · {item.size} bytes</p>
        <p>Manual details {item.edited && '· Edited ' + new Date(item.edited).toLocaleString()}</p>
        {fields.map(field => <label key={field}>{field}
          <input name={field} maxLength={500} defaultValue={item.manual[field]} />
        </label>)}
        <button>Save details</button>
      </form>}
    </article>)}
  </section>
}

interface Selection { id: string, file?: File }
interface View extends Position { pages: number, title: string, label?: string, scale: number }
type Move = (change: Partial<Position>) => void

function Session({ selection: input, close, savedImport }: {
  selection: Selection, close: () => void, savedImport: () => void
}) {
  const navigate = useNavigate()
  const [selection, setSelection] = useState(input)
  const imported = useEffectEvent((id: string) => {
    savedImport()
    void navigate('/reader/' + id)
  })
  const area = useRef<HTMLDivElement>(null)
  const sheet = useRef<HTMLDivElement>(null)
  const move = useRef<Move>(() => {})
  const [view, setView] = useState<View>()
  const [busy, setBusy] = useState(true)
  const [status, setStatus] = useState('Opening PDF…')
  const [storage, setStorage] = useState('')
  const [failure, setFailure] = useState('')
  const [retry, setRetry] = useState(0)

  useEffect(() => {
    const { id, file } = selection
    const region = area.current!
    const host = sheet.current!
    const lifetime = new AbortController()
    let drawing: AbortController | undefined
    let timeout: number, debounce: number, resize: number
    let active = false
    let saved = !file
    let dirty = false
    let position = restore(undefined, 1)
    let observer: ResizeObserver | undefined

    function flush() {
      clearTimeout(debounce)
      if (!dirty || !saved) return
      dirty = false
      updateAsset(id, position).catch(() => {
        if (!lifetime.signal.aborted) setStorage('Position not saved. Check storage or reopen the library.')
      })
    }
    function scroll() {
      if (!active) return
      const range = region.scrollHeight - region.clientHeight
      if (range <= 0) return
      position = { ...position, offset: Math.max(0, region.scrollTop / range) }
      dirty = true
      clearTimeout(debounce)
      debounce = window.setTimeout(flush, 350)
    }
    function dispose() {
      active = false
      flush()
      clearTimeout(timeout)
      clearTimeout(resize)
      observer?.disconnect()
      drawing?.abort()
      lifetime.abort()
      region.removeEventListener('scroll', scroll)
      document.removeEventListener('visibilitychange', flush)
      window.removeEventListener('pagehide', flush)
    }
    function fail(error: unknown) {
      if (lifetime.signal.aborted) return
      dispose()
      setView(undefined)
      setBusy(false)
      setStatus('')
      setFailure(error instanceof ReaderError ? error.message :
        'Unable to display this PDF completely. It may be damaged, unsupported or contain an oversized image.')
    }
    function deadline() {
      clearTimeout(timeout)
      timeout = window.setTimeout(() => fail(new ReaderError('Opening or rendering took over 30 seconds.')), timeoutMs)
    }

    async function start() {
      setFailure('')
      setStorage('')
      setBusy(true)
      setStatus('Opening PDF…')
      deadline()
      const record = file ? undefined : await readAsset(id).catch(() => undefined)
      const source = file ?? record?.blob
      if (!source || (!file && !record?.asset)) {
        throw new ReaderError('Saved PDF unavailable. Check this browser profile or import your original again.')
      }
      const bytes = await originalBytes(source)
      // PDF.js transfers the byte buffer to its worker. Snapshot the copy first.
      const original = file ? new Blob([bytes.buffer], { type: 'application/pdf' }) : undefined
      const { pdf, labels } = await openPdf(bytes, lifetime.signal, fail)
      lifetime.signal.throwIfAborted()
      const pages = pdf.numPages
      const title = file?.name || record?.asset.manual.Title || record?.asset.filename || 'PDF'
      position = restore(record?.position, pages)

      async function show(change: Partial<Position>, first = false) {
        if (lifetime.signal.aborted) return
        active = false
        flush()
        drawing?.abort()
        drawing = new AbortController()
        const { signal } = drawing
        const next = restore({ ...position, ...change }, pages)
        if (position.index !== next.index) next.offset = 0
        if (!first) deadline()
        setBusy(true)
        setStatus('Rendering…')
        try {
          const result = await drawPage(pdf, next, host, region, signal)
          if (signal.aborted) return
          if (first && file && original) {
            try {
              await createAsset({ id, pages, filename: file.name, size: file.size,
                imported: new Date().toISOString(), manual: {} },
              original, lifetime.signal)
              if (signal.aborted) return
              saved = true
              imported(id)
            } catch {
              if (signal.aborted) return
              setStorage('Session only — local storage failed. Keep your original and retry later.')
            }
          }
          clearTimeout(timeout)
          position = next
          setView({ ...position, pages, title, label: labels?.[next.index], scale: result.scale })
          setBusy(false)
          setStatus(result.warning)
          requestAnimationFrame(() => {
            if (signal.aborted) return
            region.scrollTop = next.offset * (region.scrollHeight - region.clientHeight)
            region.scrollLeft = 0
            active = true
            if (first) region.focus()
          })
          if (!first) { dirty = true; flush() }
        } catch (error) { if (!signal.aborted) fail(error) }
      }

      await show({}, true)
      if (lifetime.signal.aborted) return
      move.current = change => { void show(change) }
      region.addEventListener('scroll', scroll)
      document.addEventListener('visibilitychange', flush)
      window.addEventListener('pagehide', flush)
      let size = region.clientWidth + '/' + region.clientHeight
      observer = new ResizeObserver(() => {
        const key = region.clientWidth + '/' + region.clientHeight
        if (size !== key) {
          clearTimeout(resize)
          resize = window.setTimeout(() => { if (active) void show({}) }, 150)
        }
        size = key
      })
      observer.observe(region)
    }

    void start().catch(fail)
    return dispose
  }, [selection, retry])

  return <section className="reading">
    <header>
      <button onClick={close}>{busy ? 'Cancel' : '← Library'}</button>
      {view && <strong>{view.title}</strong>}
      {view && <nav aria-label="Reading controls">
        <button disabled={busy || !view.index} onClick={() => move.current({ index: view.index - 1 })}>Previous</button>
        <form onSubmit={event => {
          event.preventDefault()
          move.current({ index: Number(new FormData(event.currentTarget).get('page')) - 1 })
        }}>
          <label>PDF <input key={view.index} aria-label="PDF page" type="number" name="page"
            required min={1} max={view.pages} defaultValue={view.index + 1} /></label> of {view.pages}
          <button disabled={busy}>Go</button>
        </form>
        <button disabled={busy || view.index + 1 === view.pages}
          onClick={() => move.current({ index: view.index + 1 })}>Next</button>
        <button disabled={busy || view.scale <= .25} aria-label="Zoom out" onClick={() => move.current({ zoom: view.scale / 1.25 })}>−</button>
        {Math.round(view.scale * 100)}%
        <button disabled={busy || view.scale >= 4} aria-label="Zoom in" onClick={() => move.current({ zoom: view.scale * 1.25 })}>+</button>
        <button disabled={busy} onClick={() => move.current({ zoom: 'width' })}>Fit width</button>
        <button disabled={busy} onClick={() => move.current({ zoom: 'page' })}>Fit page</button>
      </nav>}
    </header>
    <div role="status">{view && !busy && <>PDF {view.index + 1} of {view.pages}
      {view.label && ' · Document label: ' + view.label} </>}{status}</div>
    {storage && <div role="alert">{storage}</div>}
    {failure && <div role="alert">{failure} <button onClick={() => { setSelection(input); setRetry(retry + 1) }}>Retry</button></div>}
    <div className="paper-area" role="region" tabIndex={0} aria-label="Reading page" ref={area}
      onKeyDown={event => {
        if (!view || busy || event.target !== event.currentTarget || !window.getSelection()?.isCollapsed ||
          event.ctrlKey || event.shiftKey || event.metaKey || event.altKey) return
        if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
          const region = event.currentTarget
          if (region.scrollWidth > region.clientWidth) return
          event.preventDefault()
          move.current({ index: view.index + (event.key === 'ArrowLeft' ? -1 : 1) })
        }
      }}>
      <div className="sheet" ref={sheet} />
    </div>
  </section>
}

export default function PdfReader() {
  const { assetId } = useParams()
  const navigate = useNavigate()
  const [selection, setSelection] = useState<Selection>()
  const current = selection ?? (assetId ? { id: assetId } : undefined)
  return <div className="pdf-reader">
    {current ? <Session key={current.id} selection={current} savedImport={() => setSelection(undefined)} close={() => {
      setSelection(undefined)
      if (assetId) void navigate('/reader')
    }} /> : <Library select={file => setSelection({ id: crypto.randomUUID(), file })} />}
  </div>
}
