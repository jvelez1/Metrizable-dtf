// Coordinates are normalized to the artwork. Both seed axes zero means all color matches.
// Append only. The numeric position is the opcode in the Rust layer stream.
export const materials = [
  'liquid',
  'holographic',
  'glitter',
  'puff',
  'neon',
  'cracked',
  'embroidery',
] as const
export const finishes = [
  'none',
  'gold',
  'chrome',
  'vintage',
  'remove',
  'protect',
  'wear',
  ...materials,
] as const
export type Finish = (typeof finishes)[number]
export const finishName: Record<Finish, string> = {
  none: 'No effect',
  gold: 'Gold',
  chrome: 'Chrome',
  vintage: 'Vintage',
  remove: 'Remove',
  protect: 'Protect',
  wear: 'Wear',
  liquid: 'Liquid Chrome',
  holographic: 'Holographic',
  glitter: 'Glitter',
  puff: 'Puff 3D',
  neon: 'Neon Glow',
  cracked: 'Cracked Ink',
  embroidery: 'Embroidery',
}
// The alloy index is persisted. Keep the order stable.
export const goldStyles = [
  'Yellow gold',
  'Champagne',
  'Rose gold',
  'Brushed gold',
  'Molten gold',
  'Antique gold',
  'Gold leaf',
] as const
export type Lighting = { angle: number; depth: number; roughness: number; alloy: number }
export const hasFinish = (id: Finish) => id !== 'none' && id !== 'remove' && id !== 'protect'
export const hasRelief = (id: Finish) =>
  hasFinish(id) && id !== 'wear' && id !== 'vintage' && id !== 'cracked'
export function defaultLighting(id: Finish): Lighting {
  return { angle: 235, depth: 65, roughness: !hasRelief(id) ? 58 : id === 'liquid' ? 18 : 30, alloy: 0 }
}
export const isMaterial = (id: Finish) => materials.some((f) => f === id)
export const canTint = (id: Finish) =>
  id === 'glitter' || id === 'neon' || id === 'puff' || id === 'embroidery'
export const mixable = [
  'gold',
  'chrome',
  'liquid',
  'holographic',
  'glitter',
  'neon',
  'puff',
  'embroidery',
  'cracked',
  'vintage',
  'wear',
] as const
export type MixFinish = (typeof mixable)[number]
export type MixPart = { finish: MixFinish; strength: number; scale: number; alloy?: number }
export const maxMix = 3
export function mixPart(finish: MixFinish): MixPart {
  return { finish, strength: finish === 'wear' ? 38 : finish === 'cracked' ? 90 : 75, scale: 100 }
}
export function mixSettings(value: unknown, base: Finish): MixPart[] {
  if (!Array.isArray(value) || !value.length || value.length > maxMix || !hasFinish(base))
    throw Error('project')
  const seen = new Set<Finish>([base])
  return value.map((part: unknown) => {
    if (
      !part ||
      typeof part !== 'object' ||
      Object.keys(part).some((key) => !['finish', 'strength', 'scale', 'alloy'].includes(key)) ||
      !('finish' in part && 'strength' in part && 'scale' in part)
    )
      throw Error('project')
    const finish = mixable.find((f) => f === part.finish)
    if (!finish || seen.has(finish) || !integer(part.strength, 0, 100) || !integer(part.scale, 25, 200))
      throw Error('project')
    seen.add(finish)
    const result: MixPart = { finish, strength: part.strength, scale: part.scale }
    if ('alloy' in part) {
      if (finish !== 'gold' || !integer(part.alloy, 0, goldStyles.length - 1)) throw Error('project')
      if (part.alloy) result.alloy = part.alloy
    }
    return result
  })
}
export function mixWords(part: MixPart) {
  return [finishes.indexOf(part.finish), part.strength, part.scale, part.alloy ?? 0]
}
export function finishLabels(layer: Layer) {
  return [layer, ...(layer.mix ?? [])].map((item) => finishName[item.finish])
}
export type Sample = [rgb: number, tolerance: number, x: number, y: number, subtract: 0 | 1]
export type Trace = { tool: 'brush' | 'lasso'; points: number[]; size: number; subtract: 0 | 1 }
export type ObjectPick = { tool: 'object'; object: number; subtract: 0 | 1 }
export type Step = Sample | Trace | ObjectPick
export type Layer = {
  samples: Step[]
  invert: boolean
  finish: Finish
  strength: number
  hidden?: true
  scale?: number
  tint?: string
  lighting?: Lighting
  mix?: MixPart[]
}
export type Studio = Layer & { layers?: Layer[] }
export const maxSamples = 8,
  maxLayers = 4,
  maxPoints = 128
export const allSample = (): Sample => [0, 100, 0, 0, 0]
export const whole = (): Layer => ({ samples: [allSample()], invert: false, finish: 'none', strength: 100 })
export function isWhole(layer: Layer) {
  const [s] = layer.samples
  return !layer.invert && layer.samples.length === 1 && Array.isArray(s) && !s[2] && s[1] === 100
}
export function layersOf(studio?: Studio): Layer[] {
  if (!studio) return []
  const { layers = [], ...base } = studio
  return [base, ...layers]
}
export function stack(layers: Layer[]): Studio | undefined {
  const [base, ...rest] = layers
  if (!base) return undefined
  return rest.length ? { ...base, layers: rest } : base
}
function integer(v: unknown, lo: number, hi: number): v is number {
  return typeof v === 'number' && Number.isInteger(v) && v >= lo && v <= hi
}
function sample(value: unknown, index: number): Step {
  if (Array.isArray(value)) {
    const [rgb, tolerance, x, y, subtract] = value
    if (
      value.length !== 5 ||
      !integer(rgb, 0, 0xffffff) ||
      !integer(tolerance, 0, 100) ||
      !integer(x, 0, 65535) ||
      !integer(y, 0, 65535) ||
      !x !== !y ||
      (subtract !== 0 && (index === 0 || subtract !== 1))
    )
      throw Error('project')
    return [rgb, tolerance, x, y, subtract]
  }
  if (!value || typeof value !== 'object' || !('subtract' in value) || !('tool' in value))
    throw Error('project')
  const { tool, subtract } = value
  if (subtract !== 0 && (index === 0 || subtract !== 1)) throw Error('project')
  if (
    tool === 'object' &&
    Object.keys(value).length === 3 &&
    'object' in value &&
    integer(value.object, 0, 11999)
  )
    return { tool, object: value.object, subtract }
  if (
    (tool !== 'lasso' && tool !== 'brush') ||
    Object.keys(value).length !== 4 ||
    !('points' in value) ||
    !('size' in value)
  )
    throw Error('project')
  const { points, size } = value
  if (
    !Array.isArray(points) ||
    points.length % 2 ||
    points.length < (tool === 'brush' ? 2 : 6) ||
    points.length > maxPoints * 2 ||
    !points.every((v) => integer(v, 0, 65535)) ||
    !integer(size, 1, 100)
  )
    throw Error('project')
  return { tool, points: points.slice(), size, subtract }
}
function validLayer(value: unknown): Layer {
  if (
    !value ||
    typeof value !== 'object' ||
    !('samples' in value) ||
    !('invert' in value) ||
    !('finish' in value) ||
    !('strength' in value)
  )
    throw Error('project')
  const hidden = 'hidden' in value
  if (
    Object.keys(value).some(
      (k) =>
        !['samples', 'invert', 'finish', 'strength', 'hidden', 'tint', 'scale', 'lighting', 'mix'].includes(
          k,
        ),
    ) ||
    (hidden && value.hidden !== true)
  )
    throw Error('project')
  const { samples, invert, finish, strength } = value
  const effect = finishes.find((f) => f === finish)
  if (
    !Array.isArray(samples) ||
    samples.length < 1 ||
    samples.length > maxSamples ||
    typeof invert !== 'boolean' ||
    !effect ||
    !integer(strength, 0, 100)
  )
    throw Error('project')
  const layer: Layer = {
    samples: samples.map(sample),
    invert,
    finish: effect,
    strength,
    ...(hidden && { hidden: true }),
  }
  if ('lighting' in value) {
    const light = value.lighting
    if (
      !hasFinish(effect) ||
      !light ||
      typeof light !== 'object' ||
      Object.keys(light).length !== 4 ||
      !('angle' in light && 'depth' in light && 'roughness' in light && 'alloy' in light) ||
      !integer(light.angle, 0, 359) ||
      !integer(light.depth, 0, 100) ||
      !integer(light.roughness, 0, 100) ||
      !integer(light.alloy, 0, effect === 'gold' ? goldStyles.length - 1 : 0)
    )
      throw Error('project')
    const { angle, depth, roughness, alloy } = light
    layer.lighting = { angle, depth, roughness, alloy }
  }
  if ('mix' in value) {
    if (!layer.lighting) throw Error('project')
    layer.mix = mixSettings(value.mix, effect)
  }
  if ('scale' in value) {
    if ((!layer.lighting && !isMaterial(effect)) || !integer(value.scale, 25, 200)) throw Error('project')
    if (value.scale !== 100) layer.scale = value.scale
  }
  if ('tint' in value) {
    if (!canTint(effect) || typeof value.tint !== 'string' || !/^#[a-fA-F0-9]{6}$/.test(value.tint))
      throw Error('project')
    layer.tint = value.tint.toLowerCase()
  }
  return layer
}
export function studioSettings(value: unknown): Studio {
  const result = validate(value)
  // 100 snapshots plus eight custom patterns must fit the bounded metadata.
  if (JSON.stringify(result).length > 8500 || objectIds(result).length > 8) throw Error('project')
  return result
}
function validate(value: unknown): Studio {
  if (!value || typeof value !== 'object' || !('layers' in value)) return validLayer(value)
  const { layers, ...first } = value
  if (!Array.isArray(layers) || !layers.length || layers.length >= maxLayers) throw Error('project')
  const studio = { ...validLayer(first), layers: layers.map(validLayer) }

  return studio
}
export function objectIds(studio?: Studio) {
  const ids = new Set<number>()
  for (const layer of layersOf(studio))
    for (const step of layer.samples) if (!Array.isArray(step) && step.tool === 'object') ids.add(step.object)
  return [...ids]
}

// V4 uses a small instruction stream. If SVG objects are selected, the
// renderer appends one shared byte per pixel (one bit per distinct object).
export function studioBytes(studio: Studio | undefined, pattern?: Uint8Array<ArrayBuffer>) {
  if (!studio) return pattern
  const objects = objectIds(studio)
  const words: number[] = []
  for (const layer of layersOf(studio)) {
    // Bits 7 and 6 signal Studio lighting and the optional mix extension.
    const light = layer.lighting
    words.push(
      layer.hidden ? 0 : finishes.indexOf(layer.finish) | (light ? 128 : 0) | (layer.mix ? 64 : 0),
      layer.strength,
      Number(layer.invert),
      layer.samples.length,
    )
    if (!layer.hidden && (light || isMaterial(layer.finish))) {
      const color = layer.tint ? parseInt(layer.tint.slice(1), 16) : 0
      words.push(layer.scale ?? 100, Number(!!layer.tint), color >>> 16, (color >>> 8) & 255, color & 255)
      if (light) words.push(light.angle & 255, light.angle >>> 8, light.depth, light.roughness, light.alloy)
    }
    if (!layer.hidden && layer.mix) {
      words.push(layer.mix.length, ...layer.mix.flatMap(mixWords))
    }
    for (const step of layer.samples) {
      if (Array.isArray(step)) {
        const [rgb, tolerance, x, y, subtract] = step
        words.push(
          0,
          subtract,
          tolerance,
          rgb >>> 16,
          (rgb >>> 8) & 255,
          rgb & 255,
          x & 255,
          x >>> 8,
          y & 255,
          y >>> 8,
        )
      } else if (step.tool === 'object') {
        words.push(1, step.subtract, objects.indexOf(step.object), 0)
      } else {
        words.push(step.tool === 'brush' ? 2 : 3, step.subtract, step.size, step.points.length / 2)
        for (const v of step.points) words.push(v & 255, v >>> 8)
      }
    }
  }
  const bytes = new Uint8Array((pattern?.length ?? 0) + words.length)
  if (pattern) bytes.set(pattern)
  bytes.set(words, pattern?.length ?? 0)
  return bytes
}
