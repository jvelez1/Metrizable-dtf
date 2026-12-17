import assert from 'node:assert/strict'
import { JSDOM } from 'jsdom'
import { fixture, type Host } from './mcp-host'
import { execute } from '../mcp/project.mjs'
import { load, pack } from '../src/files'
import type { Settings } from '../src/model'

const { DOMParser, XMLSerializer } = new JSDOM('').window
Object.assign(globalThis, { DOMParser, XMLSerializer })
const owner = { Authorization: 'Bearer fixture' }
const project = { Authorization: 'Project ' + 'c'.repeat(64) }
const engine = 'target/release/romy-dtf'
const artwork = (name: string, size: number) =>
  load(
    name,
    new TextEncoder().encode(
      '<svg xmlns="http://www.w3.org/2000/svg" width="' +
        size +
        'mm" height="12.7mm"><circle cx="10" cy="10" r="8" fill="red"/></svg>',
    ),
  )
const source = await artwork('One.svg', 25.4)
const original = await pack(source)
const other = await pack(await artwork('Other.svg', 55))
let host: Host = await fixture()
const send = (action: string, body?: string | Blob) =>
  host.request('/api/project/' + action, { headers: project, method: 'POST', body }, true)
const post = (path: string, body?: Blob | string) =>
  host.request('/api/' + path, { headers: owner, method: 'POST', body })
const grant = async (body: Blob | string) => assert.equal((await post('project/grant', body)).status, 200)
const create = async (rev: number, id: number, folder: string, body: Blob) => {
  const data = new Blob([new Uint8Array([0, folder.length]), folder, body])
  assert.equal((await post('current/' + rev + '/new/' + id, data)).status, 200)
}
type Result = {
  grantId: string
  revision: string
  designId: number
  items: { designId: number; label: string }[]
  output: { widthPx: number; heightPx: number }
  settings: Settings
  importReady: boolean
  canRedo: boolean
}
const run = async (op: string, args: unknown): Promise<Result> => execute(op, args, send, engine)
const search = () => run('search', { query: '' })
const target = (s: Result, designId = 1) => ({ grantId: s.grantId, revision: s.revision, designId })
const edit = (s: Result, changes: unknown) => run('edit', { ...target(s), changes })
try {
  await create(1000, 1, 'Coast Club', original)
  await create(1001, 2, 'Race Day', other)
  await assert.rejects(search(), /not_authorized/)
  assert.equal((await send('grant', 'edit\nCoast Club\n')).status, 400)
  assert.equal((await post('project/grant', 'read\nUnknown\n')).status, 404)
  assert.equal((await post('project/grant', new Blob(['read\nCoast Club\n', other]))).status, 422)
  await grant('read\nCoast Club\n')
  assert.equal((await host.request('/api/project/search', { method: 'POST' }, true)).status, 401)
  assert.equal((await host.request('/api/project/search', { method: 'POST', headers: project })).status, 401)
  assert.equal((await host.request('/api/current', { headers: project }, true)).status, 401)
  const first = await search()
  assert.deepEqual(first.items, [{ designId: 1, label: 'One.svg' }])
  assert.deepEqual((await run('search', { query: '%' })).items, [])
  const report = await run('inspect', target(first))
  assert.deepEqual(report.output, { widthPx: 300, heightPx: 150 })
  assert(!JSON.stringify(report).includes('One.svg'))
  await assert.rejects(run('inspect', target(first, 2)), /not_found/)
  await assert.rejects(edit(first, { width: 45 }), /not_authorized/)
  assert.equal((await post('project/grant', 'edit\nCoast Club\n')).status, 409)
  assert.equal((await post('project/revoke')).status, 200)
  await grant(new Blob(['edit\nCoast Club\n', other]))
  await assert.rejects(run('inspect', target(first)), /not_authorized/)
  const fresh = await search()
  assert(fresh.importReady)
  const { revision, grantId } = fresh
  await assert.rejects(run('import', { revision, grantId, path: '/tmp/test' }), /invalid_arguments/)
  await assert.rejects(edit(fresh, { width: 40, path: '../test' }), /invalid_patch/)
  await assert.rejects(edit(fresh, { width: 40, lpi: 150, screen: true }), /invalid_patch/)
  await assert.rejects(run('edit', { ...target(fresh, 2), changes: { width: 70 } }), /not_found/)
  assert.equal((await send('save/' + grantId + '/' + revision + '/1', other)).status, 404)
  const imported = await run('import', { revision, grantId })
  assert.equal(imported.designId, 3)
  await assert.rejects(run('import', { revision, grantId }), /stale/)
  await assert.rejects(run('import', { revision: imported.revision, grantId }), /not_found/)
  assert.equal((await search()).importReady, false)
  const changed = await edit(imported, { width: 50.8, screen: true, lpi: 35, black: true, fine: true })
  assert.deepEqual(changed.output, { widthPx: 600, heightPx: 300 })
  await assert.rejects(edit(imported, { width: 99 }), /stale/)
  const undone = await run('undo', target(changed))
  assert(undone.canRedo)
  assert.equal(undone.settings.width, 25.4)
  const redone = await run('redo', target(undone))
  assert.equal(redone.settings.width, 50.8)
  const current = await host.request('/api/current', { headers: owner })
  assert.deepEqual((await current.arrayBuffer()).slice(8), await other.arrayBuffer())
  const bytes = await host.request('/api/library/' + redone.revision + '/1', { headers: owner })
  const saved = await load('test.mdtf', new Uint8Array(await bytes.arrayBuffer()))
  assert.deepEqual(saved.source.bytes, source.source.bytes)
  assert.deepEqual(saved.aiSteps, [1])
  assert.equal((await post('library/' + redone.revision + '/trash/3')).status, 200)
  const afterTrash = await search()
  assert.deepEqual(afterTrash.items, first.items)
  await assert.rejects(run('inspect', target(afterTrash, 3)), /not_found/)
  await assert.rejects(edit(redone, { width: 90 }), /stale/)
  await assert.rejects(
    execute(
      'edit',
      { ...target(afterTrash), changes: { width: 90 } },
      async (action, body) => {
        if (action.startsWith('save/')) assert.equal((await post('project/revoke')).status, 200)
        return send(action, body)
      },
      engine,
    ),
    /not_authorized/,
  )
  await assert.rejects(search(), /not_authorized/)
  await grant('edit\nCoast Club\n')
  const before = await search()
  await host.close()
  host = await fixture(host.dir)
  await assert.rejects(search(), /not_authorized/)
  await grant('read\nCoast Club\n')
  await assert.rejects(run('inspect', target(before)), /not_authorized/)
  assert.equal((await run('inspect', target(await search()))).settings.width, 50.8)
  console.log(
    'PASS project scope, single-use import, native dimensions, saved AI history, conflicts, mid-edit revocation, restart and recovery without a tab',
  )
} finally {
  await host.close()
}
