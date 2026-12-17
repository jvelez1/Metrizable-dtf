// Fixed order is shared with the Rust mockup command. All sizes are examples.
export const models = ['crew-front-1', 'sweat-1', 'hood-1'] as const
export const sizes = ['XS', 'S', 'M', 'L', 'XL', 'XXL'] as const
export const zones = ['front', 'back', 'left', 'right', 'front-hem', 'back-hem'] as const
export type Model = (typeof models)[number]
export type Size = (typeof sizes)[number]
export type Zone = (typeof zones)[number]
export const isBack = (zone: Zone) => zone === 'back' || zone === 'back-hem'
export const isHem = (zone: Zone) => zone === 'front-hem' || zone === 'back-hem'
export const isSleeve = (zone: Zone) => zone === 'left' || zone === 'right'
export type Placement = { width: number; offset: number; below: number }
export type Garment = {
  model: Model
  size: Size
  zone: Zone
  color: string
  chest: number
  drop: number
  backDrop: number
  offset: number
  below: number
  // The selected area is always on. Old projects keep saved alternatives off.
  included?: Zone[]
  artwork?: Partial<Record<Zone, string>>
  // External artwork never changes the primary editor's production width.
  externalWidth?: number
  saved?: Partial<Record<Zone, Placement>>
}
const charts: Record<Model, number[][]> = {
  'crew-front-1': [
    [440, 575, 655],
    [480, 605, 685],
    [520, 638, 718],
    [560, 670, 750],
    [600, 700, 780],
    [640, 730, 810],
  ],
  'sweat-1': [
    [490, 570, 650],
    [525, 600, 680],
    [560, 630, 710],
    [595, 655, 735],
    [630, 680, 760],
    [665, 705, 785],
  ],
  'hood-1': [
    [505, 565, 550],
    [540, 590, 575],
    [575, 615, 600],
    [610, 640, 625],
    [645, 665, 650],
    [680, 690, 675],
  ],
}
export function measures(model: Model, size: Size) {
  const [chest, drop, backDrop] = charts[model][sizes.indexOf(size)]
  return { chest, drop, backDrop }
}
export const crew: Garment = {
  model: 'crew-front-1',
  size: 'M',
  zone: 'front',
  color: '#17191e',
  ...measures('crew-front-1', 'M'),
  offset: 0,
  below: 80,
}
const within = (n: unknown, min: number, max: number): n is number =>
  typeof n === 'number' && n >= min && n <= max && Number.isInteger(n)
function member<T extends string>(keys: readonly T[], value: unknown): value is T {
  return keys.some((k) => k === value)
}
export function garmentSettings(value: unknown): Garment {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw Error('project')
  const row: Record<string, unknown> = { ...value }
  const { model, size, color, chest, drop, offset, below } = row
  if (
    !member(models, model) ||
    !member(sizes, size) ||
    typeof color !== 'string' ||
    !/^#[a-f0-9]{6}$/i.test(color) ||
    !within(chest, 300, 850) ||
    !within(drop, 300, 950) ||
    !within(offset, -850, 850) ||
    !within(below, -950, 950)
  )
    throw Error('project')
  // Accept the seven-field front-only prototype without changing its anchor.
  const legacy = model === crew.model && Object.keys(row).length === 7
  const zone = legacy ? 'front' : row.zone
  const backDrop = legacy ? measures(model, size).backDrop : row.backDrop
  if (
    !member(zones, zone) ||
    !within(backDrop, 300, 950) ||
    Object.keys(row).length !==
      (legacy
        ? 7
        : 9 + ['saved', 'included', 'artwork', 'externalWidth'].filter((k) => row[k] !== undefined).length)
  )
    throw Error('project')
  const out: Garment = { model, size, zone, color, chest, drop, backDrop, offset, below }
  if (row.saved !== undefined) {
    if (!row.saved || typeof row.saved !== 'object' || Array.isArray(row.saved)) throw Error('project')
    const saved: NonNullable<Garment['saved']> = {}
    for (const [key, item] of Object.entries(row.saved)) {
      if (
        !member(zones, key) ||
        key === zone ||
        !item ||
        typeof item !== 'object' ||
        Object.keys(item).length !== 3 ||
        !within(item.below, -950, 950) ||
        !within(item.offset, -850, 850) ||
        typeof item.width !== 'number' ||
        !(item.width >= 1 && item.width <= 2000)
      )
        throw Error('project')
      saved[key] = { offset: item.offset, below: item.below, width: item.width }
    }
    out.saved = saved
  }
  if (row.included !== undefined) {
    if (!Array.isArray(row.included) || !row.included.length || row.included.length >= zones.length)
      throw Error('project')
    const included: Zone[] = []
    for (const z of row.included) {
      if (!member(zones, z) || !out.saved?.[z] || included.includes(z)) throw Error('project')
      included.push(z)
    }
    out.included = included
  }
  if (row.artwork !== undefined) {
    if (!row.artwork || typeof row.artwork !== 'object' || Array.isArray(row.artwork)) throw Error('project')
    const artwork: NonNullable<Garment['artwork']> = {}
    for (const [k, v] of Object.entries(row.artwork)) {
      if (!member(zones, k) || !areas(out).includes(k) || typeof v !== 'string' || !/^[0-9a-f]{64}$/.test(v))
        throw Error('project')
      artwork[k] = v
    }
    out.artwork = artwork
  }
  if (out.artwork?.[zone]) {
    if (typeof row.externalWidth !== 'number' || !(row.externalWidth >= 1 && row.externalWidth <= 2000))
      throw Error('project')
    out.externalWidth = row.externalWidth
  } else if (row.externalWidth !== undefined) throw Error('project')
  return out
}
export function assignArt(g: Garment, width: number, key?: string): Garment {
  const artwork = { ...g.artwork }
  if (key) artwork[g.zone] = key
  else delete artwork[g.zone]
  const next = { ...g }
  if (Object.keys(artwork).length) next.artwork = artwork
  else delete next.artwork
  if (key) next.externalWidth = width
  else delete next.externalWidth
  return next
}
export function areas(g: Garment) {
  return zones.filter((z) => z === g.zone || g.included?.includes(z))
}
export function placements(g: Garment, width: number) {
  const active = { width, offset: g.offset, below: g.below }
  return areas(g)
    .filter((z) => isBack(z) === isBack(g.zone))
    .map((zone) => {
      const p = zone === g.zone ? active : g.saved?.[zone]
      if (!p) throw Error('project')
      return { zone, ...p }
    })
}
export function defaults(zone: Zone, model: Model, original: number): Placement {
  if (isSleeve(zone))
    return { width: Math.min(original, 65), offset: 0, below: model === crew.model ? 30 : 70 }
  if (isHem(zone)) return { width: Math.min(original, 90), offset: 0, below: model === crew.model ? 35 : 95 }
  return { width: original, offset: 0, below: 80 }
}
export function switchZone(g: Garment, width: number, zone: Zone, original: number, removeCurrent = false) {
  if (zone === g.zone) return { garment: g, width }
  const included = areas(g).filter((z) => z !== zone && !(removeCurrent && z === g.zone))
  const saved = { ...g.saved, [g.zone]: { offset: g.offset, below: g.below, width } }
  const next = saved[zone] ?? defaults(zone, g.model, original)
  delete saved[zone]
  const garment: Garment = { ...g, zone, offset: next.offset, below: next.below, saved }
  if (included.length) garment.included = included
  else delete garment.included
  if (removeCurrent && garment.artwork) {
    garment.artwork = { ...garment.artwork }
    delete garment.artwork[g.zone]
  }
  return { garment: assignArt(garment, next.width, garment.artwork?.[zone]), width: next.width }
}

export const side = 1254
export type Frame = {
  zone: Zone
  matrix: number[]
  bounds: number[]
  scale: number[]
  aspect: number
  seam: number
  inset: number
  rect: number[]
  flags: number
}
export type Mockup = Frame & {
  id: number
  pixels: Uint8ClampedArray<ArrayBuffer>
  frames: Frame[]
}
export type Swatch = { pixels: Uint8ClampedArray; w: number; h: number }
export type ClothEngine = {
  memory: WebAssembly.Memory
  reserve: (n: number) => number
  garment: () => number
}
export type Layer = Placement & { zone: Zone; height: number; art: Swatch }
export function compose(
  engine: ClothEngine,
  cloth: Uint8ClampedArray,
  garment: Garment,
  layers: Layer[],
  id: number,
): Mockup {
  const { chest, drop, backDrop, model, color } = garmentSettings(garment)
  if (cloth.length !== side * side * 4 || !layers.length || layers.length > 4) throw Error('render')
  const n = layers.reduce((sum, { art }) => sum + 128 + art.pixels.length, cloth.length)
  const ptr = engine.reserve(n)
  if (!ptr) throw Error('render')
  const bytes = new Uint8Array(engine.memory.buffer, ptr, n)
  bytes.set(cloth)
  let pos = cloth.length
  const headers = layers.map(({ zone, art, width, height, offset, below }) => {
    if (art.pixels.length !== art.w * art.h * 4) throw Error('render')
    const start = ptr + pos
    const header = new Uint32Array(engine.memory.buffer, start, 32)
    header[14] = models.indexOf(model)
    header[15] = zones.indexOf(zone)
    header.set([
      art.w,
      art.h,
      ...[chest, isBack(zone) ? backDrop : drop, width, height, offset, below].map((mm) =>
        Math.round(mm * 1000),
      ),
      parseInt(color.slice(1), 16),
    ])
    bytes.set(art.pixels, pos + 128)
    pos += 128 + art.pixels.length
    return { zone, start }
  })
  if (engine.garment()) throw Error('render')
  const buffer = engine.memory.buffer
  const frames = headers.map(({ zone, start }) => ({
    zone,
    matrix: Array.from(new Float32Array(buffer, start + 64, 6)),
    bounds: Array.from(new Float32Array(buffer, start + 88, 4)),
    scale: Array.from(new Float32Array(buffer, start + 104, 2)),
    aspect: new Float32Array(buffer, start + 112, 1)[0],
    seam: new Float32Array(buffer, start + 116, 1)[0],
    inset: new Float32Array(buffer, start + 120, 1)[0],
    rect: Array.from(new Float32Array(buffer, start + 36, 4)),
    flags: new Uint32Array(buffer, start, 14)[13],
  }))
  const focus = frames.find((f) => f.zone === garment.zone)
  if (!focus) throw Error('render')
  return { ...focus, frames, id, pixels: new Uint8ClampedArray(buffer, ptr, cloth.length).slice() }
}

// Inverse of the Rust-supplied SVG transform for hit-testing and dragging.
export function local(frame: Frame, x: number, y: number) {
  const [a, b, c, d, e, f] = frame.matrix
  const det = a * d - b * c
  return [(d * (x - e) - c * (y - f)) / det, (a * (y - f) - b * (x - e)) / det]
}
