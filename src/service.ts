import { load, pack } from './files'
import type { DocumentState } from './model'

export const hosted = location.protocol !== 'file:'
export const endpoint = hosted ? location.origin : ''
let revision: bigint | undefined
export let token = ''
if (hosted) {
  const launch = new URLSearchParams(location.hash.slice(1)).get('key')
  if (launch) {
    sessionStorage.setItem('romy-dtf-session', launch)
    history.replaceState(null, '', location.pathname)
  }
  token = sessionStorage.getItem('romy-dtf-session') || ''
}
export async function restore() {
  const res = await fetch('/api/current', { headers: { Authorization: 'Bearer ' + token } })
  if (!res.ok) throw Error('auth')
  const body = await res.arrayBuffer()
  revision = new DataView(body).getBigUint64(0, true)
  if (body.byteLength > 8) return load('current.mdtf', new Uint8Array(body.slice(8)))
}
let pending: Promise<void> = Promise.resolve()
export function persist(doc: DocumentState) {
  const job = pending.then(async () => {
    if (revision === undefined) throw Error('auth')
    const res = await fetch('/api/current/' + revision, {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + token },
      body: await pack(doc),
    })
    if (res.status === 409) throw Error('conflict')
    if (!res.ok) throw Error('save')
    revision = new DataView(await res.arrayBuffer()).getBigUint64(0, true)
  })
  pending = job.catch(() => {})
  return job
}
