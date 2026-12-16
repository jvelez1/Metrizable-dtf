import { load, pack } from './files'
import type { DocumentState } from './model'

export const hosted = location.protocol !== 'file:'
export const endpoint = hosted ? location.origin : ''
let revision: bigint | undefined
export const currentRevision = () => revision?.toString() ?? ''
// One acknowledged version and at most one write whose outcome is unknown.
let known = ''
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
}
async function reconcile() {
  const stored = await current()
  if (stored.id !== known && stored.id !== uncertain) throw Error('conflict')
  adopt(stored)
}
// A restarted server chooses a new revision. Rebind only to the same saved bytes.
export async function reconnectLive(expected: string, clean: () => boolean) {
  if (uncertain || currentRevision() !== expected || !clean()) return false
  const stored = await current()
  if (uncertain || currentRevision() !== expected || !clean() || stored.id !== known) return false
  adopt(stored)
  return true
}
// The stored bytes, when they are not a project this version can open.
export let unreadable: Awaited<ReturnType<typeof current>> | undefined
export async function restore() {
  revision = undefined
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
export function persist(doc: DocumentState) {
  const job = pending.then(async () => {
    if (revision === undefined) throw Error('auth')
    // Resolve a lost reply before a later edit can displace the outstanding write.
    if (uncertain !== undefined) await reconcile()
    const body = await pack(doc)
    const id = await fingerprint(await body.arrayBuffer())
    const send = () => {
      uncertain = id
      return call('/api/current/' + revision, { method: 'POST', body })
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
  const next = await load('current.mdtf', new Uint8Array(stored.project))
  const a = previous.source.bytes,
    b = next.source.bytes
  if (a.length !== b.length || !a.every((byte, i) => byte === b[i])) return
  if (revision !== prior || uncertain || !clean()) return
  adopt(stored)
  return next
}
