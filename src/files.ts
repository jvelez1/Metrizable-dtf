import { objectIds } from './studio'
import { objectNames } from './svgObjects'
import { base, check, importWidth, MAX_INPUT, patternBytes, usedPatterns, printKeys } from './model'
import type { Source, DocumentState, Settings } from './model'
import { flat, inspectAttribute, inspectStylesheet, unsafe } from './css'
const encoder = new TextEncoder()
const decoder = new TextDecoder('utf-8', { fatal: true })
const signature = encoder.encode('MDTF1\n')

function dimension(raw: string | null): number {
  const m = raw?.trim().match(/^\+?(\d*\.?\d+(?:e[+-]?\d+)?)(mm|cm|in|pt|pc|px)?$/i)
  if (!m) return 0
  const unit: Record<string, number> = {
    mm: 1,
    cm: 10,
    in: 25.4,
    pt: 25.4 / 72,
    pc: 25.4 / 6,
    px: 25.4 / 96,
  }
  return Number(m[1]) * unit[m[2]?.toLowerCase() || 'px']
}
const supported = new Set(
  'svg g defs path rect circle ellipse line polyline polygon linearGradient radialGradient stop clipPath style title desc'.split(
    ' ',
  ),
)
// Namespaces of data that only Inkscape, Illustrator or Affinity read back.
const editor =
  /^https?:\/\/(www\.inkscape\.org|(inkscape|sodipodi)\.sourceforge\.net|ns\.adobe\.com|www\.serif\.com|www\.affinity\.studio)\//
const doctype = /<!DOCTYPE\s+svg(\s+(PUBLIC\s+("[^"]*"|'[^']*')|SYSTEM)\s+("[^"]*"|'[^']*'))?\s*>/i
function utf8(bytes: Uint8Array) {
  try {
    return decoder.decode(bytes)
  } catch {
    throw Error('unsupported')
  }
}
// EXIF orientations 5 to 8 turn the image by 90 degrees. The browser applies them on decode.
function sideways(exif: DataView) {
  if (exif.byteLength < 8) return false
  const little = exif.getUint16(0) === 0x4949
  const start = exif.getUint32(4, little) + 2
  if (start > exif.byteLength) return false
  const end = Math.min(exif.byteLength, start + 12 * exif.getUint16(start - 2, little))
  for (let i = start; i + 12 <= end; i += 12)
    if (exif.getUint16(i, little) === 0x0112) {
      const orientation = exif.getUint16(i + 8, little)
      return orientation >= 5 && orientation <= 8
    }
  return false
}
export function inspectSvg(bytes: Uint8Array) {
  if (bytes.length > 4_000_000) throw Error('size')
  // The parser never sees the DOCTYPE, so it cannot load a DTD.
  const text = utf8(bytes).replace(doctype, '')
  if (/<\?xml-stylesheet|<script\b/i.test(text)) throw Error('unsafe')
  if (/<!DOCTYPE|<!ENTITY/i.test(text)) throw Error('entity')
  const doc = new DOMParser().parseFromString(text, 'image/svg+xml')
  const svg = doc.documentElement
  if (
    svg.localName !== 'svg' ||
    svg.namespaceURI !== 'http://www.w3.org/2000/svg' ||
    doc.querySelector('parsererror')
  )
    throw Error('svg')
  if (svg.querySelectorAll('*').length > 12000) throw Error('size')
  for (const node of svg.querySelectorAll('*'))
    if (
      editor.test(node.namespaceURI ?? '') ||
      (node.localName === 'metadata' && node.namespaceURI === svg.namespaceURI)
    )
      node.remove()
  for (const node of [svg, ...svg.querySelectorAll('*')]) {
    if (node.localName === 'text' || node.localName === 'tspan') throw Error('text')
    if (
      !supported.has(node.localName) ||
      node.namespaceURI !== svg.namespaceURI ||
      (node !== svg && node.localName === 'svg')
    )
      throw Error('unsupported')
    let depth = 0
    for (let p = node.parentElement; p; p = p.parentElement) if (++depth > 64) throw Error('size')
    if (node.localName === 'style') {
      inspectStylesheet(node)
      node.textContent = flat(node.textContent!)
    }
    for (const attr of [...node.attributes]) {
      // The renderer drops lengths with outer spaces and splits class names only at a space.
      const v = attr.localName === 'id' ? attr.value : (attr.value = flat(attr.value))
      if (editor.test(attr.namespaceURI ?? '')) {
        node.removeAttributeNode(attr)
        continue
      }
      const link = attr.localName === 'href' && /Gradient$/.test(node.localName) && /^#[\w.-]+$/.test(v)
      if ((/^on|^href$|^src$|^base$/i.test(attr.localName) && !link) || unsafe(v)) throw Error('unsafe')
      inspectAttribute(attr.localName, v)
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
  // A real unit on either axis fixes the print size. Pixels on the other axis are 1/96 in, as in CSS.
  const physical = ['width', 'height'].some((axis) => {
    const v = svg.getAttribute(axis)
    return dimension(v) && /(mm|cm|in|pt|pc)\s*$/i.test(v!)
  })
  if (b && mw && !mh) mh = (mw * b[3]) / b[2]
  if (b && mh && !mw) mw = (mh * b[2]) / b[3]
  if (!b && !(mw && mh)) throw Error('svg')
  const notes: string[] = []
  if (!physical) notes.push('scale')
  if (!b) svg.setAttribute('viewBox', '0 0 ' + (mw * 96) / 25.4 + ' ' + (mh * 96) / 25.4)
  const width = mw || b![2],
    height = mh || b![3]
  svg.removeAttribute('width')
  svg.removeAttribute('height')
  return {
    width,
    height,
    mm: mw || 280,
    notes,
    ...(!physical && { px: mw ? (mw * 96) / 25.4 : b![2] }),
    normalized: new XMLSerializer().serializeToString(svg),
  }
}

export function inspect(name: string, bytes: Uint8Array<ArrayBuffer>): Source {
  if (!bytes.length || bytes.length > MAX_INPUT || typeof name !== 'string' || name.length > 255)
    throw Error('size')
  let data: Omit<Source, 'name' | 'type' | 'bytes'>
  const png = [137, 80, 78, 71, 13, 10, 26, 10].every((v, i) => bytes[i] === v)
  if (png) {
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
    if (
      bytes.length < 45 ||
      view.getUint32(8) !== 13 ||
      String.fromCharCode(...bytes.subarray(12, 16)) !== 'IHDR'
    )
      throw Error('png')
    let width = view.getUint32(16),
      height = view.getUint32(20)
    if (width * height > 40_000_000 || Math.max(width, height) > 16384) throw Error('size')
    let ppm = 0,
      icc = false,
      end = false,
      turned = false,
      pixels = false
    for (let i = 8; i + 12 <= bytes.length;) {
      const n = view.getUint32(i),
        id = String.fromCharCode(...bytes.subarray(i + 4, i + 8))
      if (i + 12 + n > bytes.length) throw Error('png')
      if (id === 'acTL') throw Error('unsupported')
      // One millimetre scale applies to both axes, so unequal densities need confirmation.
      if (id === 'pHYs' && n === 9 && bytes[i + 16] === 1 && view.getUint32(i + 8) === view.getUint32(i + 12))
        ppm = view.getUint32(i + 8)
      if (id === 'IDAT') pixels = true
      // Chromium ignores orientation stored after the pixel data.
      if (id === 'eXIf' && !pixels) turned = sideways(new DataView(bytes.buffer, bytes.byteOffset + i + 8, n))
      if (id === 'iCCP') icc = true
      if (id === 'IEND') {
        end = true
        break
      }
      i += 12 + n
    }
    if (!end) throw Error('png')
    if (turned) [width, height] = [height, width]
    const mm = ppm ? (width * 1000) / ppm : (width * 25.4) / 300
    data = { width, height, mm, notes: [...(!ppm ? ['scale'] : []), ...(icc ? ['icc'] : [])] }
  } else {
    const { normalized, ...source } = inspectSvg(bytes)
    data = source
  }
  const ratio = data.width / data.height
  if (!Number.isFinite(ratio) || ratio < 0.01 || ratio > 100 || data.width <= 0 || data.height <= 0)
    throw Error('size')
  // importWidth() clamps the initial width to this range.
  if ((data.mm < 1 || data.mm > 2000) && !data.notes.includes('scale')) data.notes.push('scale')
  return { name, bytes, type: png ? 'png' : 'svg', ...data }
}

const maxProject = 36 * 1024 * 1024
const maxPrints = 32
function digestKey(bytes:Uint8Array) {
  return Array.from(bytes.subarray(-32),v=>v.toString(16).padStart(2,'0')).join('')
}
// Copy the current artwork and settings only. Never embed a nested garment,
// its project history, or any of its other designs.
export async function copyPrint(input:DocumentState, label?:string) {
  const {garment,...settings}=input.snapshots[input.cursor]
  const source=label?{...input.source,name:label.slice(0,200)+'.'+input.source.type}:input.source
  const print:DocumentState={source,snapshots:[check(settings)],cursor:0}
  if(settings.pattern) print.patterns=usedPatterns({...print,patterns:input.patterns})
  const bytes=new Uint8Array(await (await pack(print)).arrayBuffer())
  return {key:digestKey(bytes),print}
}
export async function pack(doc: DocumentState) {
  const keys=printKeys(doc.snapshots)
  if(keys.size>maxPrints) throw Error('size')
  const prints:Blob[]=[]
  let total=doc.source.bytes.length
  for (const key of keys) {
    const print=doc.prints?.[key]
    if(!print || print.snapshots.length!==1 || print.snapshots[0].garment || print.prints) throw Error('project')
    const packet=await pack(print)
    total+=packet.size
    if(total>maxProject)throw Error('size')
    prints.push(packet)
  }
  const metadata = encoder.encode(
    JSON.stringify({
      name: doc.source.name,
      snapshots: doc.snapshots,
      aiSteps: doc.aiSteps,
      cursor: doc.cursor,
      // Older v1 readers require a boolean. Keep the undo position separately.
      confirmed: typeof doc.confirmed === 'number' ? doc.cursor >= doc.confirmed : doc.confirmed,
      confirmationStep: typeof doc.confirmed === 'number' ? doc.confirmed : undefined,
      patterns: usedPatterns(doc),
      printSizes:prints.length?prints.map(p=>p.size):undefined,
    }),
  )
  if (metadata.length > 1024 * 1024) throw Error('project')
  const header = new Uint8Array(10)
  header.set(signature)
  new DataView(header.buffer).setUint32(6, metadata.length + (prints.length ? 0x80000000 : 0))
  const trailer=new Uint8Array(prints.length?4:0)
  if(prints.length) new DataView(trailer.buffer).setUint32(0, doc.source.bytes.length)
  const body = new Blob([header, metadata, doc.source.bytes,...prints,trailer])
  if(body.size+32>maxProject) throw Error('size')
  const digest = await crypto.subtle.digest('SHA-256', await body.arrayBuffer())
  return new Blob([body, digest], { type: 'application/octet-stream' })
}

export const isProject = (bytes: Uint8Array) => signature.every((v, i) => v === bytes[i])

export async function load(name: string, bytes: Uint8Array<ArrayBuffer>): Promise<DocumentState> {
  return decodeDocument(name,bytes,false)
}
async function decodeDocument(name:string,bytes:Uint8Array<ArrayBuffer>,nested:boolean):Promise<DocumentState>{
  if (!isProject(bytes)) {
    // Damage to the first bytes must not be reported as an artwork problem.
    if (nested || /\.mdtf$/i.test(name)) throw Error('project')
    const source = inspect(name, bytes)
    return { source, snapshots: [{ ...base, width: importWidth(source) }], cursor: 0 }
  }
  if (bytes.length < 50 || bytes.length > 36 * 1024 * 1024) throw Error('project')
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes.slice(0, -32)))
  if (!digest.every((x, i) => bytes[bytes.length - 32 + i] === x)) throw Error('damaged')
  const view=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength)
  const word = view.getUint32(6)
  const attached = !!(word >>> 31)
  if(nested && attached) throw Error('project')
  const n=word & 0x7fffffff
  if (n > 1024 * 1024 || n + 42 >= bytes.length) throw Error('project')
  let meta: {
    name: string
    snapshots: Settings[]
    aiSteps?: number[]
    cursor: number
    confirmed?: number | boolean
    confirmationStep?: number
    patterns?: Record<string, string>
    printSizes?: number[]
  }
  let patterns: DocumentState['patterns']
  try {
    meta = JSON.parse(decoder.decode(bytes.subarray(10, 10 + n)))
    meta.snapshots = meta.snapshots.map(check)
    for (const { pattern } of meta.snapshots)
      if (pattern) {
        const text = Object.hasOwn(meta.patterns ?? {}, pattern) ? meta.patterns![pattern] : undefined
        patternBytes(text)
        patterns = { ...patterns, [pattern]: text! }
      }
  } catch {
    throw Error('project')
  }
  const { snapshots } = meta
  // Projects saved before the confirmation became an undo step only say whether it exists.
  const legacy = typeof meta.confirmed === 'boolean' ? (meta.confirmed ? 0 : undefined) : meta.confirmed
  const confirmed = meta.confirmationStep === undefined ? legacy : meta.confirmationStep
  if (
    typeof meta.name !== 'string' ||
    !Array.isArray(snapshots) ||
    snapshots.length > 100 ||
    (meta.aiSteps !== undefined &&
      (!Array.isArray(meta.aiSteps) || meta.aiSteps.length > snapshots.length ||
        meta.aiSteps.some((v, i, a) => !Number.isInteger(v) || v < 0 || v >= snapshots.length || (i > 0 && v <= a[i-1])))) ||
    !Number.isInteger(meta.cursor) ||
    meta.cursor < 0 ||
    meta.cursor >= snapshots.length ||
    (meta.confirmationStep !== undefined && meta.confirmed !== (meta.cursor >= meta.confirmationStep)) ||
    (confirmed !== undefined &&
      (!Number.isInteger(confirmed) || confirmed < 0 || confirmed >= snapshots.length))
  )
    throw Error('project')
  const keys=printKeys(snapshots)
  if(nested && (snapshots.length!==1 || snapshots[0].garment)) throw Error('project')
  if(attached !== !!keys.size || attached !== (meta.printSizes!==undefined) || keys.size>maxPrints) throw Error('project')
  const end=bytes.length-32
  const primaryEnd=attached?10+n+view.getUint32(end-4):end
  if(attached && primaryEnd>=end-4) throw Error('project')
  const source=inspect(meta.name, bytes.slice(10+n,primaryEnd))
  let prints:DocumentState['prints']
  if(attached) {
    if(!Array.isArray(meta.printSizes) || meta.printSizes.length!==keys.size)throw Error('project')
    prints={}
    let cursor=primaryEnd
    for(const size of meta.printSizes) {
      if(!Number.isInteger(size) || size<50 || cursor+size>end-4) throw Error('project')
      const data=bytes.slice(cursor,cursor+size)
      const id=digestKey(data)
      if(!keys.delete(id))throw Error('project')
      const print=await decodeDocument('print.mdtf',data,true)
      if(digestKey(new Uint8Array(await (await pack(print)).arrayBuffer()))!==id) throw Error('project')
      prints[id]=print
      cursor+=size
    }
    if(cursor!==end-4) throw Error('project')
  }
  const ids=snapshots.flatMap(s=>objectIds(s.studio))
  if(ids.length){
    if(source.type!=='svg')throw Error('project')
    const count=objectNames(inspectSvg(source.bytes).normalized).length
    if(ids.some(id=>id>=count))throw Error('project')
  }
  return {
    source,
    snapshots,
    cursor: meta.cursor,
    ...(meta.aiSteps?.length && { aiSteps: meta.aiSteps }),
    ...(confirmed !== undefined && { confirmed }),
    ...(patterns && { patterns }),
    ...(prints && { prints }),
  }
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
