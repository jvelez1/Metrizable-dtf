import { objectShapes } from './svgObjects'
// These are bundled, authored samples. User artwork only uses miniature().
import wave from './break.svg?raw'
import flower from './dahlia.svg?raw'
import bolt from './circuit.svg?raw'
import summit from './summit.svg?raw'
import { inspect } from './files'
import { base, heightMM, importWidth, patternOf, stem } from './model'

import type { DocumentState, Outputs } from './model'

// A design is the editable document in this tab, not a path or a filename.
// Keep the original data and immutable history, never full-resolution canvases.
export type Design = {
  id: number
  doc?: DocumentState
  label?: string
  name?: string
  asset?: number | null
  favorite?: boolean
  trash?: boolean
  size?: string
  stored?: boolean
  project: string
  sample: boolean
  thumbnail?: string
  original?: string
  portable: boolean
}

export const maxDesigns = 12
export const maxBytes = 72 * 1024 * 1024

function sourcesOf(doc: DocumentState) {
  return [doc.source.bytes, ...Object.values(doc.prints ?? {}).map(print => print.source.bytes)]
}

export function room(items: Design[], doc: DocumentState) {
  const sources = new Set([
    ...sourcesOf(doc),
    ...items.flatMap((item) => (item.doc ? sourcesOf(item.doc) : [])),
  ])
  let size = 0
  for (const bytes of sources) size += bytes.byteLength
  return items.length < maxDesigns && size <= maxBytes
}

export function recent(items: Design[], current: Design) {
  return [current, ...items.filter((item) => item.id !== current.id)]
}

export function matches(text: string, query: string) {
  const key = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().trim()
  return key(text).includes(key(query))
}

export function uniqueProject(name: string, projects: string[]) {
  const trimmed = name.trim()
  return (
    trimmed.length > 0 &&
    trimmed.length <= 48 &&
    !projects.some((p) => p.localeCompare(trimmed, 'en', { sensitivity: 'base' }) === 0)
  )
}

// Never display an untrusted source as HTML or an SVG URL. Downsample only
// the two already-rendered frames, once when the operator opens the library.
export function miniature(canvas: HTMLCanvasElement) {
  if (!canvas.width || !canvas.height) return
  const side = 480
  const scale = Math.min(1, side / Math.max(canvas.width, canvas.height))
  const copy = document.createElement('canvas')
  copy.width = Math.max(1, Math.round(canvas.width * scale))
  copy.height = Math.max(1, Math.round(canvas.height * scale))
  try {
    const ctx = copy.getContext('2d')
    if (!ctx) return
    ctx.imageSmoothingQuality = 'high'
    ctx.drawImage(canvas, 0, 0, copy.width, copy.height)
    return copy.toDataURL('image/png')
  } catch {
    return undefined
  }
}

export function samples(includeSummit: boolean): Design[] {
  const sources = [
    ['Low Tide', wave, 'Coast Club'],
    ['Dalia', flower, ''],
    ['Circuit 08', bolt, 'Race Day'],
  ]
  if (includeSummit) sources.push(['Summit Trail Club', summit, 'Coast Club'])
  return sources.map(([name, text, project], index) => {
    const source = inspect(name + '.svg', new TextEncoder().encode(text))
    const image = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(text)
    return {
      id: -1 - index,
      sample: true,
      portable: true,
      project,
      thumbnail: image,
      original: image,
      doc: { source, cursor: 0, snapshots: [{ ...base, width: importWidth(source) }] },
    }
  })
}

export function filename(item: Design) {
  return item.doc?.source.name ?? item.name ?? 'Artwork'
}
export function titleOf(item: Design) {
  return item.label || stem(filename(item))
}
export function sizeOf(doc: DocumentState) {
  const settings = doc.snapshots[doc.cursor]
  return +settings.width.toFixed(2) + ' × ' + +heightMM(settings, doc.source).toFixed(2) + ' mm'
}
export function dimensions(item: Design) {
  return item.doc ? sizeOf(item.doc) : item.size
}
export function distinct(items: Design[]) {
  const seen = new Set<unknown>()
  return items.filter((item) => {
    const key = item.asset ?? item.doc?.source.bytes ?? item.id
    if (seen.has(key)) return false
    seen.add(key)
    return true
  })
}

// At most one background render. Drop canvases and original bytes after a
// thumbnail is ready. This worker uses the same SVG sanitizer and Rust screen.
export function thumbnail(doc: DocumentState, worker: Worker, normalized?: string) {
  return new Promise<{ thumbnail?: string; original?: string; size: string }>((resolve, reject) => {
    const settings = doc.snapshots[doc.cursor]
    worker.onerror = () => reject(Error('render'))
    worker.onmessage = ({ data: r }: { data: Outputs }) => {
      const frame = (pixels?: Uint8ClampedArray<ArrayBuffer>) => {
        if (!pixels) return
        const c = document.createElement('canvas')
        c.width = r.w
        c.height = r.h
        c.getContext('2d')?.putImageData(new ImageData(pixels, r.w, r.h), 0, 0)
        return miniature(c)
      }
      try {
        resolve({ size: sizeOf(doc), thumbnail: frame(r.rendered), original: frame(r.before) })
      } catch (e) {
        reject(e)
      }
    }
    worker.postMessage({
      id: 0,
      source: doc.source,
      settings,
      normalized,
      objects: objectShapes(normalized,settings.studio),
      pattern: patternOf(doc, settings),
      mode: 'import',
    })
  })
}
