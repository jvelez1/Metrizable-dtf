import { garmentSnapshot } from './garmentCommands'
import { objectCount } from './effectEdit'
import { finishes, isWhole, layersOf, mixWords } from './studio'
import { header } from './model'
import type { DocumentState, Outputs } from './model'
import { token, currentRevision } from './service'

import { checks } from './checks'
export { checks, messages } from './checks'
export type Shared = {
  doc: DocumentState
  sample: boolean
  result?: Outputs
  busy: boolean
  error: string
  pending: boolean
  seq: number
  garmentBusy?: boolean
  mockup?: HTMLCanvasElement
}
export function snapshot(
  { doc, sample, result, busy, error, pending, seq }: Shared,
  revision = currentRevision(),
) {
  const s = doc.snapshots[doc.cursor],
    head = header(s, doc.source)
  const r = busy || error ? undefined : result
  const render = error ? 3 : !r ? 0 : r.w === r.tw && r.h === r.th ? 2 : 1
  const bits = checks(doc, s, r).reduce(
    (v, i) => v | (1 << i),
    error ? 1 << (error === 'size' ? 9 : error === 'lpi' ? 10 : 11) : 0,
  )
  return [
    seq,
    revision,
    Number(sample),
    doc.source.type === 'png' ? doc.source.width : 0,
    pending ? 2 : sample && doc.snapshots.length === 1 ? 0 : 1,
    render,
    bits,
    doc.cursor,
    doc.snapshots.length,
    ...head.slice(1, 10),
    ...head.slice(19, 29), // Shape, and the later settings up to the seed.
  ].join(' ')
}

// Live only. Never include SVG labels, color samples, strokes or raw mask coordinates.
export function liveSnapshot(state: Shared, revision: string) {
  const { doc } = state
  const layers = layersOf(doc.snapshots[doc.cursor].studio)
  const extended = layers.some((layer) => layer.mix)
  const rows = layers.flatMap((layer) => {
    const { lighting, samples } = layer
    const objects = samples.flatMap((s) =>
      !Array.isArray(s) && s.tool === 'object' && !s.subtract ? [s.object + 1] : [],
    )
    const color = samples.length === 1 && Array.isArray(samples[0]) && !samples[0][2]
    const mask = isWhole(layer) ? 0 : color ? 1 : objects.length === samples.length ? 2 : 3
    const mix = layer.mix?.flatMap(mixWords) ?? []
    return [
      finishes.indexOf(layer.finish),
      layer.strength,
      Number(!!layer.hidden),
      Number(layer.invert),
      layer.scale ?? 100,
      layer.tint ? parseInt(layer.tint.slice(1), 16) : 0x1000000,
      Number(!!lighting),
      lighting?.angle ?? 0,
      lighting?.depth ?? 0,
      lighting?.roughness ?? 0,
      lighting?.alloy ?? 0,
      mask,
      ...Array.from({ length: 8 }, (_, i) => (mask === 2 ? (objects[i] ?? 0) : 0)),
      ...(extended ? Array.from({ length: 12 }, (_, i) => mix[i] ?? 0) : []),
    ]
  })
  return [snapshot(state.garmentBusy ? {...state,pending:true} : state, revision), objectCount(doc.source), ...rows].join(' ') + ' | ' + garmentSnapshot(doc)
}

export function nonce() {
  return [...crypto.getRandomValues(new Uint8Array(32))].map((n) => n.toString(16).padStart(2, '0')).join('')
}
export async function exchange(key: string, op: string, body: BodyInit = '') {
  const res = await fetch('/api/share/' + op, {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + token + '.' + key },
    body,
    redirect: 'error',
    cache: 'no-store',
    keepalive: op === 'stop',
    signal: AbortSignal.timeout(op === 'publish' ? 60000 : 6000),
  })
  const text = await res.text()
  if (!res.ok) {
    if (res.status === 409) throw Error(text)
    throw Error(res.status === 401 || res.status === 403 ? 'denied' : 'unavailable')
  }
  return text
}

// Re-encode just the processed canvas. Never forward the source or its metadata.
export function thumbnail(canvas: HTMLCanvasElement): string {
  let limit = 1024
  while (limit >= 128) {
    const scale = Math.min(1, limit / Math.max(canvas.width, canvas.height))
    const copy = document.createElement('canvas')
    copy.width = Math.max(1, Math.round(canvas.width * scale))
    copy.height = Math.max(1, Math.round(canvas.height * scale))
    const ctx = copy.getContext('2d')
    if (!ctx || !canvas.width || !canvas.height) throw Error('render')
    ctx.imageSmoothingQuality = 'high'
    ctx.drawImage(canvas, 0, 0, copy.width, copy.height)
    const raw = copy.toDataURL('image/png').split(',')[1]
    if (raw && raw.length <= 1398100) return raw
    limit /= 2
  }
  throw Error('size')
}
