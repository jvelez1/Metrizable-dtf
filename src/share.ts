import { header, heightMM, unconfirmed } from './model'
import type { DocumentState, Outputs, Settings } from './model'
import { token, currentRevision } from './service'

// Stable order shared with engine/src/share.rs. No editor strings cross the bridge.
export const messages = [
  'Confirm print width. Source size was inferred.',
  'Embedded profile detected. Browser conversion to sRGB is unverified.',
  'Export resolution is below the 300 ppi reference.',
  'Source resolution below 300 ppi. Enlarging cannot recover detail.',
  'Larger than a 560 × 1,000 mm sheet in this orientation.',
  'No ink left',
  'No clear pixels detected. Check the background.',
  'Check partial opacity and screened gaps with your supplier.',
  'This shape shifts tones at 0° and 90° with this frequency. Try 22°.',
]
export function checks(d: DocumentState | undefined, s: Settings, r?: Outputs) {
  const shape = s.shape && s.shape !== 'circle'
  return [
    d && unconfirmed(d),
    d?.source.notes.includes('icc'),
    s.ppi < 300,
    d?.source.type === 'png' && (d.source.width * 25.4) / s.width < 299.95,
    s.width > 560 || (d && heightMM(s, d.source) > 1000),
    r?.visible === 0,
    r && r.visible === r.w * r.h,
    r && (r.partial > 0 || s.screen),
    s.screen && shape && s.angle % 90 === 0 && s.ppi / s.lpi <= 6,
  ].flatMap((active, i) => (active ? [i] : []))
}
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
    head[19],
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
    signal: AbortSignal.timeout(6000),
  })
  const text = await res.text()
  if (!res.ok) throw Error(res.status === 409 ? text : 'unavailable')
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
