import {
  type Studio,
  finishes,
  mixSettings,
  type Finish,
  defaultLighting,
  goldStyles,
  hasFinish,
  hasRelief,
  isMaterial,
  studioSettings,
  layersOf,
  stack,
  whole,
} from './studio'
import type { Source } from './model'
import { inspectSvg } from './files'
import { objectNames } from './svgObjects'

// A Live tab polls several times a second. Only parse the sanitized SVG once per source.
const counts = new WeakMap<Source, number>()
export function objectCount(source: Source) {
  if (source.type !== 'svg') return 0
  let count = counts.get(source)
  if (count === undefined) {
    count = objectNames(inspectSvg(source.bytes).normalized).length
    counts.set(source, count)
  }
  return count
}

// Numeric Live layout. The 22-word row ends with eight SVG object slots.
const basicRow = 22
const extendedRow = 35 // Optional count plus three four-word mix parts.
export const effectFields = [
  'effectLayer',
  'selectAll',
  'selectionColor',
  'selectionTolerance',
  'finish',
  'effectMode',
  'lightAngle',
  'effectDepth',
  'effectRoughness',
  'goldStyle',
  'effectStrength',
  'effectScale',
  'effectTint',
  'invertSelection',
  'selectionObjects',
  'effectMix',
] as const

function parseMix(value: unknown, base: Finish) {
  if (!Array.isArray(value) || value.length > 3) throw Error('invalid_patch')
  if (!value.length) return undefined
  return mixSettings(
    value.map((part: unknown) => {
      if (
        !part ||
        typeof part !== 'object' ||
        !('finish' in part && 'strength' in part) ||
        Object.keys(part).some((key) => !['finish', 'strength', 'scale', 'goldStyle'].includes(key))
      )
        throw Error('invalid_patch')
      const alloy =
        'goldStyle' in part ? goldStyles.findIndex((style) => style === part.goldStyle) : undefined
      return {
        finish: part.finish,
        strength: part.strength,
        scale: 'scale' in part ? part.scale : 100,
        ...(alloy !== undefined && { alloy }),
      }
    }),
    base,
  )
}

// Project and Live use the same mask semantics and editor validation.
export function applyEffect(studio: Studio | undefined, changes: Record<string, unknown>, source: Source) {
  const {
    effectLayer,
    selectAll,
    selectionColor,
    selectionTolerance = 10,
    finish,
    effectMode,
    lightAngle,
    effectDepth,
    effectRoughness,
    goldStyle,
    effectStrength,
    effectScale,
    effectTint,
    invertSelection,
    selectionObjects,
  } = changes
  if ('selectionTolerance' in changes && !('selectionColor' in changes)) throw Error('invalid_patch')
  const layers = layersOf(studio)
  const target = effectLayer === undefined ? Math.max(1, layers.length) : effectLayer
  if (
    typeof target !== 'number' ||
    !Number.isInteger(target) ||
    target < 1 ||
    target > Math.min(4, layers.length + 1)
  )
    throw Error('invalid_patch')
  if (
    ('selectAll' in changes && selectAll !== true) ||
    ['selectAll', 'selectionColor', 'selectionObjects'].filter((k) => k in changes).length > 1
  )
    throw Error('invalid_patch')
  const old = layers[target - 1]
  const id = finish === undefined ? (old?.finish ?? 'none') : finishes.find((f) => f === finish)
  if (!id) throw Error('invalid_patch')
  const global = selectAll === true || (!old && hasFinish(id))
  let samples = global ? whole().samples : old?.samples
  if ('selectionColor' in changes) {
    if (
      typeof selectionColor !== 'string' ||
      !/^#[a-f0-9]{6}$/i.test(selectionColor) ||
      typeof selectionTolerance !== 'number'
    )
      throw Error('invalid_patch')
    samples = [[parseInt(selectionColor.slice(1), 16), selectionTolerance, 0, 0, 0]]
  }
  if ('selectionObjects' in changes) {
    if (
      !Array.isArray(selectionObjects) ||
      !selectionObjects.length ||
      selectionObjects.length > 8 ||
      new Set(selectionObjects).size !== selectionObjects.length
    )
      throw Error('invalid_patch')
    const count = objectCount(source)
    samples = selectionObjects.map((index: unknown) => {
      if (typeof index !== 'number' || !Number.isInteger(index) || index < 1 || index > count)
        throw Error('invalid_patch')
      return { tool: 'object', object: index - 1, subtract: 0 }
    })
  }
  const same = id === old?.finish
  if (effectMode !== undefined && (!hasFinish(id) || (effectMode !== 'studio' && effectMode !== 'classic')))
    throw Error('invalid_patch')
  const studioMode =
    effectMode === undefined ? (same ? !!old?.lighting : hasFinish(id)) : effectMode === 'studio'
  const mix =
    'effectMix' in changes
      ? parseMix(changes.effectMix, id)
      : hasFinish(id)
        ? old?.mix?.filter((part) => part.finish !== id)
        : undefined
  if (mix?.length && !studioMode) throw Error('invalid_patch')
  if (
    (goldStyle !== undefined && id !== 'gold') ||
    ((effectDepth !== undefined || lightAngle !== undefined) &&
      !hasRelief(id) &&
      !mix?.some((p) => hasRelief(p.finish))) ||
    (!studioMode && [goldStyle, effectDepth, lightAngle, effectRoughness].some((v) => v !== undefined))
  )
    throw Error('invalid_patch')
  const prior = (same && old?.lighting) || defaultLighting(id)
  const lighting = {
    angle: lightAngle === undefined ? prior.angle : lightAngle,
    depth: effectDepth === undefined ? prior.depth : effectDepth,
    roughness: effectRoughness === undefined ? prior.roughness : effectRoughness,
    alloy: goldStyle === undefined ? prior.alloy : goldStyles.findIndex((style) => style === goldStyle),
  }
  const scale = effectScale === undefined && same && (studioMode || isMaterial(id)) ? old?.scale : effectScale
  const tint = effectTint === undefined && same ? old?.tint : effectTint
  layers[target - 1] = studioSettings({
    ...(studioMode && { lighting }),
    ...(mix?.length && { mix }),
    ...(scale !== undefined && { scale }),
    ...(tint !== undefined && tint !== 'default' && { tint }),
    ...(old?.hidden && { hidden: true }),
    samples,
    finish: id,
    strength:
      effectStrength === undefined
        ? !same && id === 'wear'
          ? 45
          : !same && old?.finish === 'wear'
            ? 100
            : (old?.strength ?? 100)
        : effectStrength,
    invert:
      invertSelection === undefined
        ? selectionObjects || selectionColor || global
          ? false
          : old?.invert
        : invertSelection,
  })
  return stack(layers)
}

function decodeField(key: (typeof effectFields)[number], n: number) {
  switch (key) {
    case 'finish':
      return finishes[n]
    case 'goldStyle':
      return goldStyles[n]
    case 'effectMode':
      return ['classic', 'studio'][n]
    case 'selectAll':
    case 'invertSelection':
      return [false, true][n]
    case 'effectTint':
    case 'selectionColor':
      if (key === 'effectTint' && n === 0x1000000) return 'default'
      return '#' + n.toString(16).padStart(6, '0')
    default:
      return n
  }
}

// Numeric patches only. Unset fields are dashes, including the unused object slots.
export function decodeEffects(studio: Studio | undefined, values: string[], source: Source) {
  const stride = values.length % basicRow === 0 ? basicRow : extendedRow
  if (!values.length || values.length % stride || values.length > 4 * stride) throw Error('invalid_patch')
  const targets = new Set<number>()
  for (let at = 0; at < values.length; at += stride) {
    const row = values.slice(at, at + basicRow)
    const changes: Record<string, unknown> = {}
    const objects: number[] = []
    for (const [i, v] of row.entries()) {
      if (v === '-') continue
      const n = Number(v)
      if (!Number.isSafeInteger(n) || n < 0 || String(n) !== v) throw Error('invalid_patch')
      if (i >= 14) {
        if (i !== 14 + objects.length) throw Error('invalid_patch')
        objects.push(n)
        continue
      }
      const key = effectFields[i]
      const value = decodeField(key, n)
      if (value === undefined) throw Error('invalid_patch')
      changes[key] = value
    }
    if (objects.length) changes.selectionObjects = objects
    if (stride === extendedRow) {
      const [count, ...data] = values.slice(at + basicRow, at + stride)
      const n = count === '-' ? 0 : Number(count)
      if ((count !== '-' && !/^[0-3]$/.test(count)) || data.slice(n * 4).some((v) => v !== '-'))
        throw Error('invalid_patch')
      if (count !== '-')
        changes.effectMix = Array.from({ length: n }, (_, i) => {
          const fields = data.slice(i * 4, i * 4 + 4)
          if (!fields.every((v) => /^(0|[1-9]\d*)$/.test(v))) throw Error('invalid_patch')
          const [id, strength, scale, alloy] = fields.map(Number)
          const finish = finishes[id]
          if (alloy && (finish !== 'gold' || !goldStyles[alloy])) throw Error('invalid_patch')
          return { finish, strength, scale, ...(alloy && { goldStyle: goldStyles[alloy] }) }
        })
    }
    if (!Object.keys(changes).some((k) => k !== 'effectLayer')) throw Error('invalid_patch')
    if (values.length > stride) {
      const target = changes.effectLayer
      if (typeof target !== 'number' || targets.has(target)) throw Error('invalid_patch')
      targets.add(target)
    }
    studio = applyEffect(studio, changes, source)
  }
  return studio
}
