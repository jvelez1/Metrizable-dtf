import { base, check, MAX_INPUT } from './model'
import type { Source, DocumentState, Settings } from './model'
const encoder = new TextEncoder()
const decoder = new TextDecoder('utf-8', { fatal: true })
const signature = encoder.encode('MDTF1\n')

function dimension(raw: string | null): number {
  const m = raw?.trim().match(/^([0-9]+(?:\.\d+)?)(mm|cm|in|pt|pc|px)?$/)
  if (!m) return 0
  const unit: Record<string, number> = {
    mm: 1,
    cm: 10,
    in: 25.4,
    pt: 25.4 / 72,
    pc: 25.4 / 6,
    px: 25.4 / 96,
  }
  return Number(m[1]) * unit[m[2] || 'px']
}
const supported = new Set(
  'svg g defs path rect circle ellipse line polyline polygon linearGradient radialGradient stop clipPath title desc metadata'.split(
    ' ',
  ),
)
export function inspectSvg(bytes: Uint8Array) {
  if (bytes.length > 4_000_000) throw Error('size')
  const text = decoder.decode(bytes)
  if (/<!DOCTYPE|<!ENTITY|<\?xml-stylesheet|<script\b/i.test(text)) throw Error('unsafe')
  const doc = new DOMParser().parseFromString(text, 'image/svg+xml')
  const svg = doc.documentElement
  if (
    svg.localName !== 'svg' ||
    svg.namespaceURI !== 'http://www.w3.org/2000/svg' ||
    doc.querySelector('parsererror')
  )
    throw Error('svg')
  const nodes = svg.querySelectorAll('*')
  if (nodes.length > 12000) throw Error('size')
  for (const node of [svg, ...nodes]) {
    if (node.localName === 'text' || node.localName === 'tspan') throw Error('text')
    if (
      !supported.has(node.localName) ||
      node.namespaceURI !== svg.namespaceURI ||
      (node !== svg && node.localName === 'svg')
    )
      throw Error('unsupported')
    let depth = 0
    for (let p = node.parentElement; p; p = p.parentElement) if (++depth > 64) throw Error('size')
    for (const attr of node.attributes) {
      const v = attr.value
      if (
        /^on|^href$|^src$|^base$/i.test(attr.localName) ||
        /javascript:|data:|file:|@import|\\|\/\*/i.test(v)
      )
        throw Error('unsafe')
      if (/url\s*\(/i.test(v.replace(/url\(\s*['"]?#[\w.-]+['"]?\s*\)/gi, ''))) throw Error('unsafe')
      if (
        /^(mask|filter|vector-effect|marker.*)$/i.test(attr.localName) ||
        /\b(mask|filter|vector-effect|marker[^:]*):/i.test(v)
      )
        throw Error('unsupported')
    }
  }
  const b = svg
    .getAttribute('viewBox')
    ?.trim()
    .split(/[ ,\n\t]+/)
    .map(Number)
  if (b && (b.length !== 4 || !b.every(Number.isFinite) || b[2] <= 0 || b[3] <= 0)) throw Error('svg')
  let mw = dimension(svg.getAttribute('width')),
    mh = dimension(svg.getAttribute('height'))
  if (b && mw && !mh) mh = (mw * b[3]) / b[2]
  if (b && mh && !mw) mw = (mh * b[2]) / b[3]
  if (!b && !(mw && mh)) throw Error('svg')
  const notes: string[] = []
  if (!mw || !(svg.getAttribute('width') ?? '').match(/(?:mm|cm|in|pt|pc)$/)) notes.push('scale')
  if (!b) svg.setAttribute('viewBox', '0 0 ' + (mw * 96) / 25.4 + ' ' + (mh * 96) / 25.4)
  const width = mw || b![2],
    height = mh || b![3]
  svg.removeAttribute('width')
  svg.removeAttribute('height')
  return { width, height, mm: mw || 280, notes, normalized: new XMLSerializer().serializeToString(svg) }
}

export function inspect(name: string, bytes: Uint8Array<ArrayBuffer>): Source {
  if (!bytes.length || bytes.length > MAX_INPUT || typeof name !== 'string' || name.length > 255)
    throw Error('size')
  let data: { width: number; height: number; mm: number; notes: string[] }
  const png = [137, 80, 78, 71, 13, 10, 26, 10].every((v, i) => bytes[i] === v)
  if (png) {
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
    if (
      bytes.length < 45 ||
      view.getUint32(8) !== 13 ||
      decoder.decode(bytes.subarray(12, 16)) !== 'IHDR'
    )
      throw Error('png')
    const width = view.getUint32(16),
      height = view.getUint32(20)
    if (width * height > 25_000_000 || Math.max(width, height) > 16384) throw Error('size')
    let ppm = 0,
      icc = false,
      end = false
    for (let i = 8; i + 12 <= bytes.length;) {
      const n = view.getUint32(i),
        id = decoder.decode(bytes.subarray(i + 4, i + 8))
      if (i + 12 + n > bytes.length) throw Error('png')
      if (id === 'acTL') throw Error('unsupported')
      if (id === 'pHYs' && n === 9 && bytes[i + 16] === 1) ppm = view.getUint32(i + 8)
      if (id === 'iCCP') icc = true
      if (id === 'IEND') {
        end = true
        break
      }
      i += 12 + n
    }
    if (!end) throw Error('png')
    const mm = ppm ? (width * 1000) / ppm : (width * 25.4) / 300
    data = { width, height, mm, notes: [...(!ppm ? ['scale'] : []), ...(icc ? ['icc'] : [])] }
  } else {
    const { width, height, mm, notes } = inspectSvg(bytes)
    data = { width, height, mm, notes }
  }
  const ratio = data.width / data.height
  if (!Number.isFinite(ratio) || ratio < 0.01 || ratio > 100 || data.width <= 0 || data.height <= 0)
    throw Error('size')
  return { name, bytes, type: png ? 'png' : 'svg', ...data }
}

export async function pack(doc: DocumentState) {
  const metadata = encoder.encode(
    JSON.stringify({ name: doc.source.name, snapshots: doc.snapshots, cursor: doc.cursor }),
  )
  const header = new Uint8Array(10)
  header.set(signature)
  new DataView(header.buffer).setUint32(6, metadata.length)
  const body = new Blob([header, metadata, doc.source.bytes])
  const digest = await crypto.subtle.digest('SHA-256', await body.arrayBuffer())
  return new Blob([body, digest], { type: 'application/octet-stream' })
}

export async function load(name: string, bytes: Uint8Array<ArrayBuffer>): Promise<DocumentState> {
  if (!signature.every((v, i) => v === bytes[i])) {
    const source = inspect(name, bytes)
    const width = Math.max(1, Math.min(2000, Math.round(source.mm * 1000) / 1000))
    return { source, snapshots: [{ ...base, width }], cursor: 0 }
  }
  if (bytes.length < 50 || bytes.length > 36 * 1024 * 1024) throw Error('project')
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes.slice(0, -32)))
  if (!digest.every((x, i) => bytes[bytes.length - 32 + i] === x)) throw Error('damaged')
  const n = new DataView(bytes.buffer, bytes.byteOffset).getUint32(6)
  if (n > 128000 || n + 42 >= bytes.length) throw Error('project')
  const meta = JSON.parse(decoder.decode(bytes.subarray(10, 10 + n)))
  if (
    !Array.isArray(meta?.snapshots) ||
    meta.snapshots.length > 100 ||
    !Number.isInteger(meta.cursor) ||
    meta.cursor < 0 ||
    meta.cursor >= meta.snapshots.length
  )
    throw Error('project')
  const snapshots: Settings[] = meta.snapshots.map(check)
  return { source: inspect(meta.name, bytes.slice(10 + n, -32)), snapshots, cursor: meta.cursor }
}

export function download(blob: Blob, name: string) {
  const a = document.createElement('a')
  a.href = URL.createObjectURL(blob)
  a.download = name
  document.body.append(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(a.href), 30000)
}
