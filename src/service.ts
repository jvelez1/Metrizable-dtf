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
function connect() {
  const launch = new URLSearchParams(location.hash.slice(1)).get('key')
  if (launch) {
    sessionStorage.setItem('romy-dtf-session', launch)
    history.replaceState(null, '', location.pathname)
  }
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
