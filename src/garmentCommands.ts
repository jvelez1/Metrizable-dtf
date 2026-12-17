import { areas, assignArt, crew, measures, models, sizes, switchZone, zones, type Zone } from './garment'
import { advance, heightMM, unconfirmed, type DocumentState } from './model'
import { copyPrint } from './files'

export const garmentActions = [
  'garment_configure',
  'garment_add_placement',
  'garment_update_placement',
  'garment_remove_placement',
] as const
const configuration = ['model', 'size', 'color', 'chest', 'drop', 'backDrop']
const placement = ['zone', 'width', 'offset', 'below', 'fromZone']

export function areaDocument(doc: DocumentState, zone: Zone) {
  const s = doc.snapshots[doc.cursor],
    g = s.garment
  if (!g || !areas(g).includes(zone)) throw Error('invalid_patch')
  const key = g.artwork?.[zone]
  const source = key ? doc.prints?.[key] : doc
  if (!source) throw Error('project')
  const { garment, width } = switchZone(g, g.externalWidth ?? s.width, zone, s.width)
  const settings = { ...source.snapshots[source.cursor], width }
  return { garment, width, source, settings }
}

// Fixed numeric fields for the Live bridge. No artwork IDs, labels, paths or source bytes.
export function garmentSnapshot(doc: DocumentState) {
  const g = doc.snapshots[doc.cursor].garment
  if (!g) return '-'
  const rows = areas(g).flatMap((zone) => {
    const { garment, width, source, settings } = areaDocument(doc, zone)
    const inferred = unconfirmed({
      ...source,
      snapshots: [settings],
      cursor: 0,
      confirmed: source.confirmed !== undefined && source.confirmed <= source.cursor ? 0 : undefined,
    })
    return [
      zones.indexOf(zone),
      Math.round(width * 1000),
      Math.round(heightMM(settings, source.source) * 1000),
      garment.offset,
      garment.below,
      settings.ppi,
      settings.lpi,
      Number(settings.screen && settings.shape !== 'stochastic'),
      Number(!!g.artwork?.[zone]),
      Number(inferred),
    ]
  })
  return [
    models.indexOf(g.model),
    sizes.indexOf(g.size),
    parseInt(g.color.slice(1), 16),
    g.chest,
    g.drop,
    g.backDrop,
    zones.indexOf(g.zone),
    ...rows,
  ].join(' ')
}

export function decodeGarment(action: string, words: string[]) {
  const fields =
    action === garmentActions[0] ? configuration : action === garmentActions[3] ? ['zone'] : placement
  if (words.length !== fields.length) throw Error('invalid_patch')
  const patch: Record<string, unknown> = {}
  fields.forEach((key, i) => {
    if (words[i] === '-') return
    const n = Number(words[i])
    if (!Number.isSafeInteger(n)) throw Error('invalid_patch')
    switch (key) {
      case 'model':
        patch[key] = models[n]
        break
      case 'size':
        patch[key] = sizes[n]
        break
      case 'zone':
        patch[key] = zones[n]
        break
      case 'fromZone':
        patch[key] = n === 6 ? 'editor' : zones[n]
        break
      case 'color':
        patch[key] = '#' + n.toString(16).padStart(6, '0')
        break
      case 'width':
        patch[key] = n / 1000
        break
      default:
        patch[key] = n
    }
  })
  return patch
}

export async function editGarment(
  doc: DocumentState,
  action: string,
  patch: unknown,
  read?: (id: number) => Promise<DocumentState>,
) {
  const invalid = (): never => {
    throw Error('invalid_patch')
  }
  if (!patch || typeof patch !== 'object' || Array.isArray(patch)) return invalid()
  const data: Record<string, unknown> = { ...patch }
  const keys = Object.keys(data)
  const current = doc.snapshots[doc.cursor]
  let g = current.garment ?? crew
  let width = g.externalWidth ?? current.width
  let prints = doc.prints
  if (action === garmentActions[0]) {
    if (!keys.length || keys.some((k) => !configuration.includes(k))) return invalid()
    const model = models.find((m) => m === (data.model === undefined ? g.model : data.model))
    const size = sizes.find((s) => s === (data.size === undefined ? g.size : data.size))
    if (!model || !size) return invalid()
    const chart = model !== g.model || size !== g.size ? measures(model, size) : {}
    g = { ...g, ...chart, ...data, model, size }
  } else {
    const zone = zones.find((z) => z === data.zone)
    if (!zone) return invalid()
    const active = current.garment ? areas(g) : []
    const existing = active.includes(zone)
    if (action === garmentActions[3]) {
      if (!existing || keys.length !== 1) return invalid()
      if (active.length === 1) {
        const next = advance(doc, { ...current, garment: undefined })
        return mark(next)
      }
      const focused = switchZone(g, width, zone, current.width)
      const other = g.zone === zone ? active.find((z) => z !== zone) : g.zone
      if (!other) return invalid()
      const next = switchZone(focused.garment, focused.width, other, current.width, true)
      g = next.garment
      width = next.width
    } else {
      if (!(action === garmentActions[1] ? !existing : action === garmentActions[2] && existing))
        return invalid()
      if (keys.some((k) => !placement.includes(k) && k !== 'sourceDesignId')) return invalid()
      if (!current.garment && zone !== 'front') {
        const first = switchZone(g, width, zone, current.width, true)
        g = first.garment
        width = first.width
      }
      const next = switchZone(g, width, zone, current.width)
      let key = next.garment.artwork?.[zone]
      if ('fromZone' in data) {
        if ('sourceDesignId' in data) return invalid()
        if (data.fromZone === 'editor') key = undefined
        else {
          const from = active.find((z) => z === data.fromZone)
          if (!from) return invalid()
          key = g.artwork?.[from]
        }
      }
      const { sourceDesignId: id } = data
      if ('sourceDesignId' in data) {
        if (!read || typeof id !== 'number' || !Number.isSafeInteger(id) || !id) return invalid()
        const copy = await copyPrint(await read(id))
        key = copy.key
        prints = { ...prints, [key]: copy.print }
      }
      const value = data.width === undefined ? next.width : data.width
      if (
        typeof value !== 'number' ||
        !(value >= 1 && value <= 2000) ||
        Math.abs(value * 1000 - Math.round(value * 1000)) > 1e-6
      )
        return invalid()
      width = value
      g = assignArt(next.garment, width, key)
      if ('offset' in data) Object.assign(g, { offset: data.offset })
      if ('below' in data) Object.assign(g, { below: data.below })
    }
  }
  const next = advance(prints ? { ...doc, prints } : doc, {
    ...current,
    garment: g,
    width: g.externalWidth === undefined ? width : current.width,
  })
  if (JSON.stringify(next.snapshots[next.cursor]) === JSON.stringify(current)) throw Error('no_change')
  return mark(next)
}
function mark(next: DocumentState) {
  return { ...next, aiSteps: [...(next.aiSteps ?? []), next.cursor] }
}
