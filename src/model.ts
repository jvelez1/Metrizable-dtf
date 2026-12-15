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
export const shapes = ['circle', 'square', 'diamond', 'rhombus', 'ellipse', 'lines', 'crosshatch'] as const
export type Shape = (typeof shapes)[number]
// Only a shape other than the circle is stored. Projects without one keep their exact bytes
// and still open in versions that only know the circle.
export type Settings = typeof base & { shape?: Shape }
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
  cursor: number
  confirmed?: number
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
export function finest({ shape, lpi, reduction }: Settings) {
  const gap = reduction / 100,
    ink = 1 - gap
  const diamond = (c: number, stretch: number) => Math.sqrt((2 * c * stretch) / (1 + stretch ** 2))
  const cells = {
    circle: () => [2 * radius(ink, 1), Math.SQRT2 - 2 * radius(ink, 1)],
    square: () => [Math.sqrt(ink), 1 - Math.sqrt(ink)],
    diamond: () => [diamond(ink, 1), diamond(gap, 1)],
    rhombus: () => [diamond(ink, 1.75), diamond(gap, 1.75)],
    ellipse: () => [radius(ink, 1.5) / 0.75, 1 - radius(ink, 1.5) / 0.75],
    lines: () => [ink, gap],
    crosshatch: () => [1 - Math.sqrt(gap), Math.sqrt(gap)],
  }[shape ?? 'circle']()
  return cells.map((c) => (Math.min(1, Math.max(0, c)) * 25.4) / lpi)
}
export const stem = (name: string) =>
  name
    .replace(/\.[^.]*$/, '')
    .replace(/[^\p{L}\p{N}_. -]/gu, '_')
    .slice(0, 96) || 'Artwork'

export function check(s: Settings): Settings {
  if (!s || typeof s !== 'object') throw Error('project')
  const { shape = 'circle', ...rest } = s
  const valid: Settings = { ...base }
  if (Object.keys(rest).length !== Object.keys(base).length || !shapes.includes(shape))
    throw Error('project')
  for (const field of Object.keys(base) as (keyof typeof base)[]) {
    if (typeof s[field] !== typeof base[field]) throw Error('project')
    Object.assign(valid, { [field]: s[field] })
  }
  for (const [v, min, max] of [
    [s.width, 1, 2000],
    [s.ppi, 72, 1200],
    [s.lpi, 1, 200],
    [s.angle, 0, 180],
    [s.tolerance, 0, 100],
    [s.reduction, 0, 100],
  ]) {
    if (!Number.isFinite(v) || v < min || v > max) throw Error('range')
  }
  if (
    ![s.ppi, s.lpi, s.angle, s.tolerance, s.reduction].every(Number.isInteger) ||
    !/^#[a-f0-9]{6}$/i.test(s.color)
  )
    throw Error('range')
  if (shape !== 'circle') valid.shape = shape
  return valid
}

export function header(s: Settings, source: Source, w = 0, h = 0) {
  check(s)
  const flags =
    +s.black +
    2 * +s.white +
    4 * +s.custom +
    8 * +s.screen +
    16 * +s.fine +
    32 * +s.glow +
    64 * +s.smooth
  const head = new Uint32Array(20)
  head.set([
    1,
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
  head[19] = shapes.indexOf(s.shape ?? 'circle')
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
}
export type Request = {
  id: number
  settings: Settings
  source: Source
  mode: 'import' | 'draft' | 'detail' | 'export'
  token: string
}
export type Engine = {
  memory: WebAssembly.Memory
  reserve: (size: number) => number
  process: () => number
}

export function rust(engine: Engine, head: Uint32Array, rgba?: Uint8ClampedArray) {
  const len = 80 + (rgba?.length ?? 0)
  const ptr = engine.reserve(len)
  if (!ptr) throw Error('size')
  const view = new Uint8Array(engine.memory.buffer, ptr, len)
  view.set(new Uint8Array(head.buffer), 0)
  if (rgba) view.set(rgba, 80)
  const status = engine.process()
  if (status) throw Error(['', 'range', 'lpi', 'size'][status] ?? 'render')
  // An allocation during processing can grow memory and detach the input view.
  head.set(new Uint32Array(engine.memory.buffer, ptr, 20))
  if (rgba) rgba.set(new Uint8Array(engine.memory.buffer, ptr + 80, rgba.length))
}
export function advance(doc: DocumentState, settings: Settings, replace = false): DocumentState {
  const snapshots = doc.snapshots.slice(0, doc.cursor + (replace ? 0 : 1))
  snapshots.push(check(settings))
  let { confirmed, ...rest } = doc
  if (confirmed! > doc.cursor) confirmed = undefined // It was undone, and this edit replaces it.
  if (snapshots.length > 100) {
    snapshots.shift()
    if (confirmed) confirmed--
  }
  return {
    ...rest,
    snapshots,
    cursor: snapshots.length - 1,
    ...(confirmed !== undefined && { confirmed }),
  }
}
export function confirm(doc: DocumentState): DocumentState {
  const next = advance(doc, doc.snapshots[doc.cursor])
  return { ...next, confirmed: next.cursor }
}
