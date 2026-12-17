import { base, check, patternBytes } from './model'
import type { Settings } from './model'

// Recipes omit size, resolution and artwork-specific effect layers. Applying it copies the values
// into the project, so a later change to the recipe never alters existing work.
export type Recipe = { name: string; settings: Partial<Settings>; pattern?: string }

// Starting points for the screen. None has been printed.
export const builtin: Recipe[] = [
  {
    name: 'Logo on white',
    settings: { white: true, tolerance: 12, clean: true, edge: 10 },
  },
  {
    name: 'Soft feel',
    settings: { screen: true, lpi: 35, reduction: 40, fine: true },
  },
  {
    name: 'Photo on dark shirt',
    settings: {
      black: true,
      tolerance: 35,
      screen: true,
      shape: 'stochastic',
      shadows: 60,
      reduction: 25,
      highlights: 5,
      fine: true,
    },
  },
  {
    name: 'Vintage',
    settings: { screen: true, lpi: 30, reduction: 20, fine: true, wear: 45 },
  },
  {
    name: 'Engraved lines',
    settings: { screen: true, shape: 'lines', lpi: 25, angle: 45, shadows: 15, reduction: 45, highlights: 70 },
  },
]

const size = ({ width, ppi, garment }: Settings) => ({ width, ppi, garment })
export const applied = (recipe: Recipe, current: Settings) =>
  check({ ...base, ...recipe.settings, ...size(current) })

export function capture(name: string, current: Settings, patterns: Record<string, string> = {}): Recipe {
  // A mask contains source-relative sample positions and belongs only to its artwork.
  const { width, ppi, studio, garment, ...settings } = check(current)
  const pattern = settings.pattern && patterns[settings.pattern]
  return { name, settings, ...(pattern && { pattern }) }
}

// Recipes come from a file or from browser storage, so nothing in them is trusted.
export function parse(text: string): Recipe[] {
  try {
    if (text.length > 2_000_000) throw Error()
    const list: Recipe[] = JSON.parse(text)
    if (!Array.isArray(list) || list.length > 100) throw Error()
    return list.map(({ name, settings, pattern }) => {
      if (typeof name !== 'string' || !name.trim() || name.length > 40) throw Error()
      const { width, ppi, ...needed } = base
      // Missing settings would become defaults, and could replace a good recipe of the same name.
      if (Object.hasOwn(settings, 'studio') || Object.hasOwn(settings, 'garment')) throw Error('recipes')
      if (!Object.keys(needed).every((k) => Object.hasOwn(settings, k))) throw Error()
      const clean = capture(name, applied({ name, settings }, base))
      if (!clean.settings.pattern) return clean
      patternBytes(pattern)
      return { ...clean, pattern }
    })
  } catch {
    throw Error('recipes')
  }
}

const key = 'romy-dtf-recipes'
export function stored(): Recipe[] {
  let text
  try {
    text = localStorage.getItem(key)
  } catch {}
  if (!text) return []
  try {
    return parse(text)
  } catch (e) {
    // Set unreadable recipes aside, so that new ones can be saved without losing them.
    try {
      localStorage.setItem(key + '-unreadable', text)
      localStorage.removeItem(key)
    } catch {}
    throw e
  }
}
// Recipes with the same name are replaced.
export function keep(added: Recipe[], without?: string): Recipe[] {
  const names = new Set([without, ...added.map((r) => r.name)])
  const list = [...stored().filter((r) => !names.has(r.name)), ...added].sort((a, b) =>
    a.name.localeCompare(b.name),
  )
  if (list.length > 100) throw Error('recipes')
  try {
    localStorage.setItem(key, JSON.stringify(list))
  } catch {
    throw Error('storage')
  }
  return list
}
