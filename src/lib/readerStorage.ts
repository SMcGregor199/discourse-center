export const fields = ['Title', 'Author', 'Publication', 'Year', 'Volume', 'Issue', 'Pages', 'DOI or URL'] as const
export interface Asset {
  id: string
  filename: string
  size: number
  imported: string
  pages: number
  manual: Partial<Record<typeof fields[number], string>>
  edited?: string
}
export interface Position {
  index: number
  offset: number
  zoom: number | 'width' | 'page'
}
export function restore(value: Partial<Position> | undefined, pages: number): Position {
  const { index = 0, offset = 0, zoom } = value ?? {}
  return {
    index: Number.isInteger(index) ? Math.max(0, Math.min(index, pages - 1)) : 0,
    offset: Number.isFinite(offset) ? Math.min(1, Math.max(0, offset)) : 0,
    zoom: zoom === 'page' ? zoom : typeof zoom === 'number' && Number.isFinite(zoom)
      ? Math.min(4, Math.max(.25, zoom)) : 'width',
  }
}

const stores = ['assets', 'originals', 'positions']
let connection: IDBDatabase | undefined

// Keep all dependent reads and writes in one transaction. Only acknowledge commit.
function transaction<T>(names: string[], mode: IDBTransactionMode,
  start: (tx: IDBTransaction, result: (value: T) => void) => void, signal?: AbortSignal) {
  return new Promise<T>((resolve, reject) => {
    function run(db: IDBDatabase) {
      try {
        signal?.throwIfAborted()
        const tx = db.transaction(names, mode)
        let value: T
        const abort = () => {
          try { tx.abort() } catch { /* Already committed */ }
        }
        signal?.addEventListener('abort', abort)
        tx.onabort = () => {
          signal?.removeEventListener('abort', abort)
          reject(tx.error)
        }
        tx.oncomplete = () => {
          signal?.removeEventListener('abort', abort)
          resolve(value)
        }
        try { start(tx, result => { value = result }) } catch (error) {
          abort()
          reject(error)
        }
      } catch (error) { reject(error) }
    }
    if (connection) return run(connection)
    const request = indexedDB.open('discourse-center-reader', 1)
    let blocked = false
    request.onblocked = () => { blocked = true; reject() }
    request.onerror = () => reject(request.error)
    request.onupgradeneeded = () => {
      for (const name of stores) request.result.createObjectStore(name)
    }
    request.onsuccess = () => {
      const db = request.result
      if (blocked) return db.close()
      if (connection) db.close()
      else {
        connection = db
        db.onclose = db.onversionchange = () => { db.close(); connection = undefined }
      }
      run(connection ?? db)
    }
  })
}

export const listAssets = () => transaction<Asset[]>(['assets'], 'readonly', (tx, done) => {
  const request = tx.objectStore('assets').getAll()
  request.onsuccess = () => done(request.result)
})

export const readAsset = (id: string) => transaction<{
  asset: Asset, blob: Blob, position: Position
}>(stores, 'readonly', (tx, done) => {
  const asset = tx.objectStore('assets').get(id)
  const bytes = tx.objectStore('originals').get(id)
  const state = tx.objectStore('positions').get(id)
  state.onsuccess = () => done({ asset: asset.result, blob: bytes.result, position: state.result })
})

export const createAsset = (asset: Asset, original: Blob, signal: AbortSignal) =>
  transaction<void>(stores, 'readwrite', tx => {
    tx.objectStore('assets').add(asset, asset.id)
    tx.objectStore('originals').add(original, asset.id)
    tx.objectStore('positions').add(restore(undefined, asset.pages), asset.id)
  }, signal)

export const removeAsset = (id: string) => transaction<void>(stores, 'readwrite', tx => {
  for (const name of stores) tx.objectStore(name).delete(id)
})

// A stale tab must never resurrect a removed document.
export function updateAsset(id: string, change: Position | Pick<Asset, 'manual' | 'edited'>) {
  return transaction<void>(['assets', 'positions'], 'readwrite', tx => {
    const assets = tx.objectStore('assets')
    const request = assets.get(id)
    request.onsuccess = () => {
      if (!request.result) return tx.abort()
      if ('index' in change) tx.objectStore('positions').put(change, id)
      else assets.put({ ...request.result, ...change }, id)
    }
  })
}
