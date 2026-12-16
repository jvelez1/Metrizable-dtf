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
