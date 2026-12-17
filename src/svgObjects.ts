import { objectIds, type Studio } from './studio'

// Only parse the sanitized, self-contained result of inspectSvg. Keep the
// viewBox, styles, definitions, ancestor transforms and clipping geometry.
function parts(normalized: string) {
  const root = new DOMParser().parseFromString(normalized, 'image/svg+xml').documentElement
  const items = Array.from(root.getElementsByTagNameNS('http://www.w3.org/2000/svg', '*')).filter((el) => {
    if (!['path', 'rect', 'circle', 'ellipse', 'line', 'polygon', 'polyline'].includes(el.localName))
      return false
    for (let p = el.parentElement; p && p !== root; p = p.parentElement) if (p.localName !== 'g') return false
    return true
  })
  return { root, items }
}
export function objectNames(normalized?: string) {
  if (!normalized) return []
  return parts(normalized).items.map((e, i) => i + 1 + ' · ' + (e.id || e.localName).slice(0, 48))
}
export function objectShapes(normalized: string | undefined, studio?: Studio) {
  const ids = objectIds(studio)
  if (!ids.length) return undefined
  if (!normalized) throw Error('project')
  return isolate(normalized, ids)
}

// These are navigation aids only. Keep the same numbering and projected
// positions as the masks, with a bounded page even for complex imports.
export function objectThumbnails(normalized: string | undefined, first: number, count: number) {
  if (!normalized || normalized.length > 256 * 1024 || !count) return []
  const ids = Array.from({ length: Math.min(4, count) }, (_, i) => first + i)
  return isolate(normalized, ids).map((svg) => 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg))
}

function isolate(normalized: string, ids: number[]) {
  const { root, items } = parts(normalized)
  const parents = items.map((e) => e.parentNode)
  for (const item of items) item.remove()
  const serializer = new XMLSerializer()
  return ids.map((id) => {
    const item = items[id],
      parent = parents[id]
    if (!item || !parent) throw Error('project')
    parent.appendChild(item)
    const shape = serializer.serializeToString(root)
    item.remove()
    return shape
  })
}
