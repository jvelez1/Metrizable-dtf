import { load, pack } from './files'
import { header, type DocumentState } from './model'
import { areas } from './garment'
import { areaDocument } from './garmentCommands'

export const hosted = location.protocol !== 'file:'
export const endpoint = hosted ? location.origin : ''
let revision: bigint | undefined
export const currentRevision = () => revision?.toString() ?? ''
// One acknowledged version and at most one write whose outcome is unknown.
let known = ''
// A second design can have identical file bytes. Reconciliation must also
// verify the active row before accepting a new revision after a restart.
let bound: number | undefined
let pendingId: number | undefined
export type Target = { id: number; project: string; existing: boolean }
export type Command = 'project' | 'move' | 'favorite' | 'rename' | 'trash' | 'restore' | 'duplicate'
export type Entry = {
  id: number
  name: string | null
  label: string
  project: string
  asset: number | null
  favorite: number
  trash: number
  stored: number
}
export type Catalog = { current: number; projects: string[]; items: Entry[] }
function validEntry(value: unknown): value is Entry {
  return (
    !!value &&
    typeof value === 'object' &&
    'id' in value &&
    Number.isSafeInteger(value.id) &&
    'name' in value &&
    (typeof value.name === 'string' || value.name === null) &&
    'label' in value &&
    typeof value.label === 'string' &&
    'project' in value &&
    typeof value.project === 'string' &&
    'asset' in value &&
    (value.asset === null || Number.isSafeInteger(value.asset)) &&
    'favorite' in value &&
    (value.favorite === 0 || value.favorite === 1) &&
    'trash' in value &&
    (value.trash === 0 || value.trash === 1) &&
    'stored' in value &&
    (value.stored === 0 || value.stored === 1)
  )
}
function validate(res: Response) {
  if (res.status === 401) throw Error('auth')
  if (res.status === 409) throw Error('conflict')
  if (!res.ok) throw Error('catalog')
}
async function index(version: bigint): Promise<Catalog> {
  const res = await call('/api/library/' + version)
  validate(res)
  const data: unknown = await res.json()
  if (
    !data ||
    typeof data !== 'object' ||
    !('current' in data) ||
    typeof data.current !== 'number' ||
    !('projects' in data) ||
    !Array.isArray(data.projects) ||
    !data.projects.every((p: unknown) => typeof p === 'string') ||
    !('items' in data) ||
    !Array.isArray(data.items) ||
    !data.items.every(validEntry) ||
    !data.items.some((i: Entry) => i.id === data.current && !i.trash)
  )
    throw Error('catalog')
  return { current: data.current, projects: data.projects, items: data.items }
}
export async function catalog() {
  await pending
  if (revision === undefined || uncertain) throw Error('catalog')
  const version = revision
  const data = await index(version)
  if (revision !== version || (bound !== undefined && data.current !== bound)) throw Error('conflict')
  bound = data.current
  return data
}
export async function readDesign(id: number) {
  const version = revision
  if (version === undefined) throw Error('catalog')
  const res = await call('/api/library/' + version + '/' + id)
  validate(res)
  return load('design.mdtf', new Uint8Array(await res.arrayBuffer()))
}
export async function copyExample(doc: DocumentState, project: string, label: string) {
  const name = new TextEncoder().encode(label)
  const folder = new TextEncoder().encode(project)
  const body = new Blob([new Uint8Array([name.length, folder.length]), name, folder, await pack(doc)])
  return mutation('example', 0, body)
}
export async function organize(op: Command, id: number, value = '') {
  return mutation(op, id, value)
}
async function mutation(op: Command | 'example', id: number, value: string | Blob) {
  await pending
  if (revision === undefined || uncertain) throw Error('catalog')
  const version = revision
  const res = await call('/api/library/' + version + '/' + op + '/' + id, { method: 'POST', body: value })
  validate(res)
  const next = new DataView(await res.arrayBuffer()).getBigUint64(0, true)
  if (next !== version + 1n || revision !== version) throw Error('conflict')
  revision = next
}
let uncertain: string | undefined
export let token = ''
export let liveAvailable = false
function connect() {
  const launch = new URLSearchParams(location.hash.slice(1)).get('key')
  if (launch) {
    sessionStorage.setItem('romy-dtf-session', launch)
    sessionStorage.setItem(
      'romy-live',
      new URLSearchParams(location.hash.slice(1)).get('live') === '1' ? '1' : '0',
    )
    history.replaceState(null, '', location.pathname)
  }
  liveAvailable = sessionStorage.getItem('romy-live') === '1'
  token = sessionStorage.getItem('romy-dtf-session') || ''
  return !!launch
}
if (hosted) {
  connect()
  // A new link pasted into an open tab does not load the page again. Unsaved edits still ask first.
  globalThis.onhashchange = () => {
    if (connect()) location.reload()
  }
}
// The app refuses connections while it restarts or is busy. Repeating a save is safe because it names a revision.
async function call(path: string, init?: RequestInit, waits = [300, 1000, 3000]): Promise<Response> {
  const res = await fetch(path, { ...init, headers: { Authorization: 'Bearer ' + token } }).catch((e) => {
    if (!waits.length) throw e
  })
  if (res && (res.status !== 503 || !waits.length)) return res
  await new Promise((done) => setTimeout(done, waits[0]))
  return call(path, init, waits.slice(1))
}
// Plan with the native engine before an automatic edit can strand a hidden print.
// A render header with no pixel payload checks physical size, resolution and screen.
export async function checkGarmentOutput(doc: DocumentState) {
  const garment = doc.snapshots[doc.cursor].garment
  if (!garment) return
  for (const zone of areas(garment)) {
    const { source, settings } = areaDocument(doc, zone)
    const body = header(settings, source.source)
    const response = await call('/api/render', {
      method: 'POST', body, redirect: 'error', signal: AbortSignal.timeout(3000),
    }, [])
    if (!response.ok || (await response.arrayBuffer()).byteLength !== body.byteLength) throw Error('invalid_patch')
  }
}

// Include the entire file. Damage to the artwork can leave the appended checksum intact.
async function fingerprint(project: ArrayBuffer) {
  return new Uint8Array(await crypto.subtle.digest('SHA-256', project)).join()
}
async function current() {
  const res = await call('/api/current')
  if (res.status === 401) throw Error('auth')
  if (!res.ok) throw Error('save')
  const body = await res.arrayBuffer()
  const project = body.slice(8)
  return { revision: new DataView(body).getBigUint64(0, true), project, id: await fingerprint(project) }
}
// Allows saving over this stored project. Until then persist() refuses.
function adopt(stored: Awaited<ReturnType<typeof current>>) {
  revision = stored.revision
  known = stored.id
  uncertain = undefined
  pendingId = undefined
}
async function reconcile() {
  const stored = await current()
  if (bound !== undefined) {
    const row = (await index(stored.revision)).current
    if (row === pendingId && stored.id === uncertain) bound = row
    // A different tab may have edited the destination and returned to the
    // same active file. Never replay a switch against a later catalog.
    else if (row !== bound || stored.id !== known || (pendingId !== undefined && pendingId !== bound))
      throw Error('conflict')
  } else if (stored.id !== known && stored.id !== uncertain) throw Error('conflict')
  adopt(stored)
}
// A restarted server chooses a new revision. Rebind only to the same saved bytes.
export async function reconnectLive(expected: string, clean: () => boolean) {
  if (uncertain || currentRevision() !== expected || !clean()) return false
  const stored = await current()
  if (bound !== undefined && (await index(stored.revision)).current !== bound) return false
  if (uncertain || currentRevision() !== expected || !clean() || stored.id !== known) return false
  adopt(stored)
  return true
}
// The stored bytes, when they are not a project this version can open.
export let unreadable: Awaited<ReturnType<typeof current>> | undefined
export async function restore() {
  revision = undefined
  bound = undefined
  unreadable = undefined
  const stored = await current()
  let doc
  if (stored.project.byteLength)
    try {
      doc = await load('current.mdtf', new Uint8Array(stored.project))
    } catch {
      unreadable = stored
      throw Error('stored')
    }
  adopt(stored)
  return doc
}
export function startAgain() {
  if (unreadable) adopt(unreadable)
  unreadable = undefined
}
let pending: Promise<void> = Promise.resolve()
export function persist(doc: DocumentState, target?: Target) {
  const job = pending.then(async () => {
    if (revision === undefined) throw Error('auth')
    // Resolve a lost reply before a later edit can displace the outstanding write.
    if (uncertain !== undefined) await reconcile()
    const body = await pack(doc)
    const id = await fingerprint(await body.arrayBuffer())
    const send = () => {
      uncertain = id
      pendingId = target?.id ?? bound
      let suffix = ''
      let file = body
      if (target) {
        if (bound === target.id) suffix = '/edit/' + target.id
        else if (target.existing) suffix = '/open/' + target.id
        else {
          const label = new TextEncoder().encode(target.project)
          file = new Blob([new Uint8Array([label.length >> 8, label.length & 255]), label, body])
          suffix = '/new/' + target.id
        }
      }
      return call('/api/current/' + revision + suffix, { method: 'POST', body: file })
    }
    let res = await send()
    if (res.status === 409) {
      // Revisions change when the app restarts, and a repeated save can meet its own first attempt.
      await reconcile()
      res = await send()
    }
    if (res.status === 409) throw Error('conflict')
    if (res.status === 401) throw Error('auth')
    if (!res.ok) throw Error('save')
    revision = new DataView(await res.arrayBuffer()).getBigUint64(0, true)
    known = id
    bound = pendingId
    pendingId = undefined
    uncertain = undefined
  })
  pending = job.catch(() => {})
  return job
}

// Only the approving tab can submit a complete project. Validate the same v1 bytes
// that another tab will restore. A lost acknowledgement must not cause another edit.
export async function commitReviewed(doc: DocumentState, key: string, id: string, revisionAtReview: string) {
  await pending
  if (!revisionAtReview || !/^[a-f0-9]{32}$/.test(id) || uncertain || currentRevision() !== revisionAtReview)
    throw Error('conflict')
  const packed = await pack(doc)
  const bytes = await packed.arrayBuffer()
  await load('current.mdtf', new Uint8Array(bytes))
  const expected = await fingerprint(bytes)
  if (currentRevision() !== revisionAtReview) throw Error('conflict')
  try {
    const response = await fetch('/api/share/commit', {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + token + '.' + key },
      body: new Blob([id, packed]),
      redirect: 'error',
      signal: AbortSignal.timeout(15000),
    })
    if (!response.ok) throw Error('conflict')
    const next = new DataView(await response.arrayBuffer()).getBigUint64(0, true)
    if (next !== BigInt(revisionAtReview) + 1n) throw Error('conflict')
    revision = next
    known = expected
  } catch {
    // Reconcile exactly once. Never resubmit the write after a restart or conflict.
    const stored = await current()
    if (stored.id !== expected || stored.revision !== BigInt(revisionAtReview) + 1n) throw Error('conflict')
    if (bound !== undefined && (await index(stored.revision)).current !== bound) throw Error('conflict')
    adopt(stored)
  }
}

// A broadcast only hints that a revision exists. Authenticate the read, compare
// the original and re-check the local draft after every asynchronous operation.
export async function refreshReviewed(expected: string, previous: DocumentState, clean: () => boolean) {
  const prior = revision
  if (!clean() || uncertain || prior === undefined || expected !== String(prior + 1n)) return
  const stored = await current()
  if (String(stored.revision) !== expected || !clean()) return
  if (bound !== undefined && (await index(stored.revision)).current !== bound) return
  const next = await load('current.mdtf', new Uint8Array(stored.project))
  const a = previous.source.bytes,
    b = next.source.bytes
  if (a.length !== b.length || !a.every((byte, i) => byte === b[i])) return
  if (revision !== prior || uncertain || !clean()) return
  adopt(stored)
  return next
}

// The owner controls a single, process-local project grant. Never retry grant
// creation automatically: a lost response must not re-arm a consumed import.
export async function projectAccess(action: 'status' | 'grant' | 'revoke' = 'status', body?: Blob) {
  const res = await call('/api/project/' + action, { method: 'POST', body, redirect: 'error' }, [])
  validate(res)
  const [line, project] = (await res.text()).split('\n')
  const [start, latest, edit, staged, seconds, variants] = line.split(' ')
  return {
    start: BigInt(start),
    latest: BigInt(latest),
    project,
    edit: edit === 'true',
    variants: variants === 'true',
    staged: staged === 'true',
    minutes: Math.ceil(Number(seconds) / 60),
  }
}
export type ProjectAccess = Awaited<ReturnType<typeof projectAccess>>

export async function followProject(access: ProjectAccess, previous: DocumentState, clean: () => boolean) {
  const prior = revision
  if (prior === undefined || uncertain || prior < access.start || prior >= access.latest || !clean()) return
  const list = await index(access.latest)
  if (list.current !== bound || !clean()) return
  const stored = await current()
  if (stored.revision !== access.latest || !clean()) return
  const next = stored.id === known ? undefined : await load('current.mdtf', new Uint8Array(stored.project))
  if (next) {
    const bytes = previous.source.bytes
    if (next.source.bytes.length !== bytes.length || !bytes.every((b, i) => next.source.bytes[i] === b))
      return
  }
  if (revision !== prior || uncertain || !clean()) return
  adopt(stored)
  return { list, next }
}
