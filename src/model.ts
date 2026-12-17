import { garmentSettings, type Garment } from './garment'
import { objectIds, studioBytes, studioSettings, type Studio } from './studio'
export const MAX_INPUT = 32 * 1024 * 1024
export const base = {
  width: 280,
  ppi: 300,
  lpi: 35,
  angle: 22,
  reduction: 0,
  black: false,
  white: false,
  custom: false,
  color: '#ff593f',
  tolerance: 18,
  screen: false,
  fine: false,
  glow: false,
  smooth: true,
}
// In the order of the engine's shape numbers.
export const shapes = [
  'circle',
  'square',
  'diamond',
  'rhombus',
  'ellipse',
  'lines',
  'crosshatch',
  'stochastic',
  'custom',
] as const
export type Shape = (typeof shapes)[number]
// Settings added after the first release, with the values that reproduce it. A default is never
// stored, so projects that do not use them keep their exact bytes and open in older versions.
export const added = {
  shape: 'circle' as Shape,
  detail: 100,
  detailWidth: 0.22,
  edge: 0,
  clean: false,
  dot: 0.25,
  wear: 0,
  wearSize: 3,
  seed: 1,
  pattern: '', // Key in the patterns of the document.
}
// With separate tones, reduction is the midtones. Both values are present or neither.
type Tones = { shadows?: number; highlights?: number }
export type Settings = typeof base & Partial<typeof added> & Tones & { studio?: Studio; garment?: Garment }
export const full = (s: Settings) => ({
  ...added,
  shadows: s.reduction,
  highlights: s.reduction,
  ...s,
})
export type Source = {
  name: string
  type: 'svg' | 'png'
  bytes: Uint8Array<ArrayBuffer>
  width: number
  height: number
  mm: number
  notes: string[]
  px?: number // Page width in document pixels, for an SVG without a physical unit.
}
// confirmed is the undo step that accepted an inferred print size.
export type DocumentState = {
  source: Source
  snapshots: Settings[]
  aiSteps?: number[]
  cursor: number
  confirmed?: number
  patterns?: Record<string, string>
  // Flat, immutable copies. Only referenced copies travel with the history.
  prints?: Record<string, DocumentState>
}
export function printKeys(snapshots: Settings[]) {
  return new Set(snapshots.flatMap(s=>Object.values(s.garment?.artwork ?? {})))
}
// A pattern is one cell of 64 × 64 grey levels in base64. The project stores each one once, and
// the undo steps refer to it by a key made from its content.
export const patternSide = 64
export const patternText = (grey: Uint8Array) => btoa(String.fromCharCode(...grey))
export function patternBytes(text: unknown) {
  if (typeof text !== 'string' || text.length > 6000) throw Error('project')
  const grey = Uint8Array.from(atob(text), (c) => c.charCodeAt(0))
  if (grey.length !== patternSide ** 2) throw Error('project')
  return grey
}
export function patternKey(text: string) {
  let hash = 0x811c9dc5
  for (const c of text) hash = Math.imul(hash ^ c.charCodeAt(0), 0x01000193)
  return (hash >>> 0).toString(16).padStart(8, '0')
}
export const patternOf = (doc: DocumentState, s: Settings) => doc.patterns?.[s.pattern ?? '']
// Only the patterns that some undo step uses. Up to 8 fit in the metadata of a project.
export function usedPatterns(doc: DocumentState) {
  const used = Object.entries(doc.patterns ?? {}).filter(([key]) =>
    doc.snapshots.some((s) => s.pattern === key),
  )
  return used.length ? Object.fromEntries(used) : undefined
}
export function addPattern(doc: DocumentState, text: string): [DocumentState, string] {
  const key = patternKey(text)
  // Count what remains after the next edit, which drops the undone steps and, in a full history,
  // the oldest one. Their patterns stay until then, because the edit may change nothing.
  const snapshots = doc.snapshots.slice(0, doc.cursor + 1).slice(-99)
  const kept = new Set(Object.keys(usedPatterns({ ...doc, snapshots }) ?? {})).add(key)
  if (kept.size > 8) throw Error('patterns')
  return [{ ...doc, patterns: { ...usedPatterns(doc), [key]: text } }, key]
}
// The history drops old steps, so the imported width comes from the source.
export const importWidth = (source: Source) =>
  Math.max(1, Math.min(2000, Math.round(source.mm * 1000) / 1000))
// Entering a different width also settles an inferred size. Undoing it asks again.
export const unconfirmed = (doc: DocumentState) =>
  doc.source.notes.includes('scale') &&
  !(doc.cursor >= doc.confirmed!) && // Also true without a confirmation.
  doc.snapshots[doc.cursor].width === importWidth(doc.source)
// Drafts are rendered at a bounded size and then enlarged on screen.
export const draftScale = (w: number, h: number) => Math.min(1, 1800 / Math.max(w, h))
export const widthAt = (px: number, ppi: number) => Math.round((px * 25400) / ppi) / 1000
export const heightMM = (s: Settings, source: Source) =>
  Math.round(((s.width * source.height) / source.width) * 1000) / 1000
// Long radius, in cells, of the ellipse that covers this fraction of a cell. Inverts the engine's rank.
function radius(coverage: number, stretch: number) {
  const segment = (r: number, side: number) =>
    r > side ? r * r * Math.acos(side / r) - side * Math.sqrt(r * r - side * side) : 0
  let low = 0,
    high = stretch
  for (let i = 0; i < 40; i++) {
    const r = (low + high) / 2
    const area = Math.PI * r * r - 2 * segment(r, 0.5) - 2 * segment(r, stretch / 2)
    if (area < coverage * stretch) low = r
    else high = r
  }
  return low
}
// Thinnest ink and gap of a solid area in mm. Separate dots and holes count by the largest disc
// that fits inside, continuous lines and channels by their narrowest point.
export function finest(s: Settings) {
  const { shape, lpi, ppi, dot, reduction, shadows, highlights } = full(s)
  // A stochastic dot takes whole output pixels, as in the engine.
  if (shape === 'stochastic') {
    const mm = (Math.ceil((Math.round(dot * 1000) * ppi) / 25400) * 25.4) / ppi
    return [mm, mm]
  }
  const diamond = (c: number, stretch: number) => Math.sqrt((2 * c * stretch) / (1 + stretch ** 2))
  const sizes = [shadows, reduction, highlights]
    .filter((r) => r % 100)
    .map((r) => {
      const gap = r / 100,
        ink = 1 - gap
      return {
        circle: () => [2 * radius(ink, 1), Math.SQRT2 - 2 * radius(ink, 1)],
        square: () => [Math.sqrt(ink), 1 - Math.sqrt(ink)],
        diamond: () => [diamond(ink, 1), diamond(gap, 1)],
        rhombus: () => [diamond(ink, 1.75), diamond(gap, 1.75)],
        ellipse: () => [radius(ink, 1.5) / 0.75, 1 - radius(ink, 1.5) / 0.75],
        lines: () => [ink, gap],
        crosshatch: () => [1 - Math.sqrt(gap), Math.sqrt(gap)],
        custom: () => [0, 0], // Unknown. It depends on the image.
      }[shape]()
    })
  return [0, 1].map((i) => {
    const cells = Math.min(...sizes.map((size) => size[i]))
    return (Math.min(1, Math.max(0, cells)) * 25.4) / lpi
  })
}
export const stem = (name: string) =>
  name
    .replace(/\.[^.]*$/, '')
    .replace(/[^\p{L}\p{N}_. -]/gu, '_')
    .slice(0, 96) || 'Artwork'

const limits: Partial<Record<keyof Settings, [min: number, max: number, whole: boolean]>> = {
  width: [1, 2000, false],
  ppi: [72, 1200, true],
  lpi: [1, 200, true],
  angle: [0, 180, true],
  tolerance: [0, 100, true],
  reduction: [0, 100, true],
  shadows: [0, 100, true],
  highlights: [0, 100, true],
  detail: [0, 100, true],
  detailWidth: [0.05, 2, false],
  edge: [0, 100, true],
  dot: [0.05, 2, false],
  wear: [0, 100, true],
  wearSize: [0.2, 20, false],
  seed: [0, 9999, true],
}
// Returns the settings in a fixed order, without defaults of later versions.
export function check(s: Settings): Settings {
  if (!s || typeof s !== 'object') throw Error('project')
  const given: Record<string, unknown> = { ...s }
  const valid: Record<string, unknown> = {}
  if (given.studio !== undefined) valid.studio = studioSettings(given.studio)
  delete given.studio
  if (given.garment !== undefined) valid.garment = garmentSettings(given.garment)
  delete given.garment
  const known = { ...base, ...added, shadows: 0, highlights: 0 }
  for (const [key, normal] of Object.entries(known)) {
    const value = given[key]
    delete given[key]
    if (value === undefined && !(key in base)) continue
    if (typeof value !== typeof normal) throw Error('project')
    if (!(key in added) || value !== normal) valid[key] = value
  }
  if (Object.keys(given).length || 'shadows' in valid !== 'highlights' in valid) throw Error('project')
  const settings = valid as Settings
  if (!shapes.includes(settings.shape ?? 'circle')) throw Error('project')
  if (settings.pattern ? !/^[a-f0-9]{8}$/.test(settings.pattern) : settings.shape === 'custom')
    throw Error('project')
  for (const [key, [min, max, whole]] of Object.entries(limits)) {
    const v = valid[key] as number | undefined
    if (v !== undefined && !(v >= min && v <= max && (!whole || Number.isInteger(v)))) throw Error('range')
  }
  if (!/^#[a-f0-9]{6}$/i.test(settings.color)) throw Error('range')
  return settings
}

// Size of the engine's command header.
const words = 32
export const headerBytes = 4 * words
export function header(s: Settings, source: Source, w = 0, h = 0) {
  const v = full(check(s))
  const flags =
    +s.black +
    2 * +s.white +
    4 * +s.custom +
    8 * +s.screen +
    16 * +s.fine +
    32 * +s.glow +
    64 * +s.smooth +
    128 * +v.clean
  const head = new Uint32Array(words)
  head.set([
    2,
    Math.round(s.width * 1000),
    Math.round(heightMM(s, source) * 1000),
    s.ppi,
    s.lpi,
    s.angle,
    flags,
    s.tolerance,
    parseInt(s.color.slice(1), 16),
    s.reduction,
    w,
    h,
  ])
  const um = (mm: number) => Math.round(mm * 1000)
  head.set(
    [
      shapes.indexOf(v.shape),
      v.shadows,
      v.highlights,
      v.detail,
      um(v.detailWidth),
      v.edge,
      um(v.dot),
      v.wear,
      um(v.wearSize),
      v.seed,
    ],
    19,
  )
  if (v.studio) {
    head[0] = 4
    head[29] = studioBytes(v.studio)?.length ?? 0
    head[30] = (v.studio.layers?.length ?? 0) + objectIds(v.studio).length * 65536
  }
  return head
}
export interface Outputs {
  id: number
  error?: string
  rendered?: Uint8ClampedArray<ArrayBuffer>
  before?: Uint8ClampedArray<ArrayBuffer>
  w: number
  h: number
  tw: number
  th: number
  inputCoverage: number
  coverage: number
  visible: number
  partial: number
  png?: Uint8Array<ArrayBuffer>
  selected?: number
  overlay?: Uint8ClampedArray<ArrayBuffer>
}
export type Request = {
  id: number
  settings: Settings
  source: Source
  showMask?: boolean
  activeLayer?: number
  objects?: string[]
  mode: 'import' | 'draft' | 'detail' | 'export'
  token: string
  pattern?: string
}
export type Engine = {
  memory: WebAssembly.Memory
  reserve: (size: number) => number
  process: () => number
  object_bit: (bit:number) => number
}

export function rust(engine: Engine, head: Uint32Array, rgba?: Uint8ClampedArray, pattern?: Uint8Array) {
  const start = headerBytes + (pattern?.length ?? 0)
  const len = start + (rgba?.length ?? 0)
  const ptr = engine.reserve(len)
  if (!ptr) throw Error('size')
  const view = new Uint8Array(engine.memory.buffer, ptr, len)
  view.set(new Uint8Array(head.buffer), 0)
  if (pattern) view.set(pattern, headerBytes)
  if (rgba) view.set(rgba, start)
  const status = engine.process()
  if (status) throw Error(['', 'range', 'lpi', 'size'][status] ?? 'render')
  // An allocation during processing can grow memory and detach the input view.
  head.set(new Uint32Array(engine.memory.buffer, ptr, words))
  if (rgba) rgba.set(new Uint8Array(engine.memory.buffer, ptr + start, rgba.length))
}
export function advance(doc: DocumentState, settings: Settings, replace = false): DocumentState {
  const snapshots = doc.snapshots.slice(0, doc.cursor + (replace ? 0 : 1))
  snapshots.push(check(settings))
  let { confirmed, aiSteps, ...rest } = doc
  const offset = snapshots.length > 100 ? 1 : 0
  aiSteps = aiSteps?.filter((i) => i >= offset && i < snapshots.length - 1).map((i) => i - offset)
  if (confirmed! > doc.cursor) confirmed = undefined // It was undone, and this edit replaces it.
  if (snapshots.length > 100) {
    snapshots.shift()
    if (confirmed) confirmed--
  }
  if (rest.prints) {
    const keys = printKeys(snapshots)
    rest.prints = Object.fromEntries(Object.entries(rest.prints).filter(([id])=>keys.has(id)))
    if(!keys.size) delete rest.prints
  }
  return {
    ...rest,
    ...(aiSteps?.length && { aiSteps }),
    snapshots,
    cursor: snapshots.length - 1,
    ...(confirmed !== undefined && { confirmed }),
  }
}
export function confirm(doc: DocumentState): DocumentState {
  const next = advance(doc, doc.snapshots[doc.cursor])
  return { ...next, confirmed: next.cursor }
}
