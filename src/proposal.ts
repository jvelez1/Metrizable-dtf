import { decodeEffects } from './effectEdit'
import { added, advance, check, full, shapes, type DocumentState, type Settings } from './model'

const fields = [
  'width',
  'ppi',
  'lpi',
  'angle',
  'reduction',
  'tolerance',
  'color',
  'shape',
  'black',
  'white',
  'custom',
  'screen',
  'fine',
  'glow',
  'smooth',
  'clean',
  'shadows',
  'highlights',
  'detail',
  'detailWidth',
  'edge',
  'dot',
  'wear',
  'wearSize',
  'seed',
] as const
export function candidate(doc: DocumentState, proposal: string) {
  const [id, action, status, ...values] = proposal.split(' ')
  if (action === 'undo' || action === 'redo') {
    const cursor = doc.cursor + (action === 'undo' ? -1 : 1)
    if (!doc.snapshots[cursor] || status !== 'requested' || !/^[a-f0-9]{32}$/.test(id)) throw Error('project')
    return { ...doc, cursor }
  }
  if (
    !/^[a-f0-9]{32}$/.test(id) ||
    action !== 'edit' ||
    !['review', 'requested'].includes(status) ||
    values.length < fields.length ||
    (values.length > fields.length && status !== 'requested')
  )
    throw Error('project')
  const snapshot = doc.snapshots[doc.cursor]
  const current = full(snapshot)
  const next: Settings = { ...snapshot }
  values.slice(0, fields.length).forEach((value, i) => {
    if (value === '-') return
    const n = Number(value)
    if (!/^\d+$/.test(value) || !Number.isSafeInteger(n)) throw Error('range')
    const key = fields[i]
    if (['width', 'detailWidth', 'dot', 'wearSize'].includes(key)) Object.assign(next, { [key]: n / 1000 })
    else if (key === 'color') next.color = '#' + n.toString(16).padStart(6, '0')
    else if (key === 'shape') {
      if (!shapes[n] || shapes[n] === 'custom') throw Error('range') // It needs an image.
      next.shape = shapes[n]
    } else if (typeof current[key] === 'boolean') {
      if (n > 1) throw Error('range')
      Object.assign(next, { [key]: !!n })
    } else Object.assign(next, { [key]: n })
  })
  // The tones are stored together or not at all. The one that was not requested keeps its value.
  if (values[16] !== '-' || values[17] !== '-') {
    const { shadows = current.shadows, highlights = current.highlights } = next
    const uniform = shadows === next.reduction && highlights === next.reduction
    Object.assign(next, uniform ? { shadows: undefined, highlights: undefined } : { shadows, highlights })
  }
  if (values.length > fields.length) {
    next.studio = decodeEffects(snapshot.studio, values.slice(fields.length), doc.source)
    if (JSON.stringify(full(check(snapshot))) === JSON.stringify(full(check(next)))) throw Error('no_change')
  }
  const changed = advance(doc, next)
  return { ...changed, aiSteps: [...(changed.aiSteps ?? []), changed.cursor] }
}

export function differences(before: Settings, after: Settings) {
  // Undo and redo can change every setting. An empty value is a tone that follows the reduction,
  // or no pattern.
  const normal = { ...added, shadows: '', highlights: '' }
  const keys = [...fields, 'pattern'] as const
  const read = (s: Settings, key: (typeof keys)[number]) => s[key] ?? normal[key as keyof typeof normal]
  return keys
    .filter((k) => read(before, k) !== read(after, k))
    .map((k) => [k, read(before, k), read(after, k)] as const)
}
