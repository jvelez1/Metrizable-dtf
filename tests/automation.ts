import assert from 'node:assert/strict'
import { JSDOM } from 'jsdom'
import { fixture, type Host } from './mcp-host'
import { execute } from '../mcp/project.mjs'
import { load, pack } from '../src/files'
import { defaultLighting, materials } from '../src/studio'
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
  svgObjectCount: number
  importReady: boolean
  canCreateVariants: boolean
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
  assert.equal(fresh.canCreateVariants, false)
  await assert.rejects(run('variant', { ...target(fresh), name: 'Denied' }), /not_authorized/)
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
  for (const patch of [
    { finish: 'remove' },
    { selectionObjects: [1,1] },
    { selectionObjects: [2] },
    { selectionObjects: [1], selectAll: true },
    { selectionObjects: [1], selectionColor: '#ffffff' },
    { finish: 'chrome', effectLayer: 2 },
    { selectAll: true, selectionColor: '#ff0000' },
    { selectionTolerance: 4 },
    { selectionColor: '#f00' },
    { selectionColor: '#ff0000', finish: 'unknown' },
    { selectionColor: '#ff0000', effectStrength: 101 },
    { selectionColor: '#ff0000', invertSelection: null },
  ])
    await assert.rejects(edit(imported, patch), /invalid_patch/)
  const changed = await edit(imported, {
    width: 50.8,
    screen: true,
    lpi: 35,
    black: true,
    fine: true,
    selectionColor: '#ff0000',
    selectionTolerance: 5,
    finish: 'gold',
    effectStrength: 84,
  })
  assert.deepEqual(changed.settings.studio, {
    samples: [[0xff0000, 5, 0, 0, 0]],
    finish: 'gold',
    lighting: defaultLighting('gold'),
    invert: false,
    strength: 84,
  })
  assert.deepEqual(changed.output, { widthPx: 600, heightPx: 300 })
  await assert.rejects(edit(imported, { width: 99 }), /stale/)
  const undone = await run('undo', target(changed))
  assert(undone.canRedo)
  assert.equal(undone.settings.width, 25.4)
  assert.equal(undone.settings.studio, undefined)
  const redone = await run('redo', target(undone))
  assert.equal(redone.settings.width, 50.8)
  assert.deepEqual(redone.settings.studio, changed.settings.studio)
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
  const global = await edit(await search(), { effectLayer: 2, finish: 'chrome' })
  assert.equal(global.settings.studio?.layers?.[0].finish, 'chrome')
  assert.deepEqual(global.settings.studio?.layers?.[0].samples, [[0, 100, 0, 0, 0]])
  assert.equal(global.settings.studio?.finish, 'gold')
  const rebased = await edit(global, { effectLayer: 1, selectAll: true })
  assert.equal(rebased.settings.studio?.layers?.[0].finish, 'chrome')
  assert.deepEqual(rebased.settings.studio?.samples, [[0, 100, 0, 0, 0]])
  let last = rebased
  for (const finish of materials) {
    last = await edit(last, { effectLayer: 3, finish, effectScale: 145 })
    const top = last.settings.studio?.layers?.[1]
    assert.equal(top?.finish, finish)
    assert.equal(top.scale, 145)
    assert.deepEqual(top.samples, [[0, 100, 0, 0, 0]])
  }
  last = await edit(last, { effectTint: '#abcDEF' })
  assert.equal(last.settings.studio?.layers?.[1].tint, '#abcdef')
  await assert.rejects(edit(last, { effectScale: 201 }))
  await assert.rejects(edit(last, { finish: 'cracked', effectTint: '#000000' }))
  last = await edit(last, { finish: 'chrome' })
  assert.equal(last.settings.studio?.layers?.[1].tint, undefined)
  assert.equal(last.settings.studio?.layers?.[1].scale, undefined)
  await assert.rejects(edit(last, { goldStyle: 'Rose gold' }))
  await assert.rejects(edit(last, { effectDepth: 101 }))
  await assert.rejects(edit(last, { lightAngle: null }))
  await assert.rejects(edit(last, { finish: 'wear', lightAngle: 90 }))
  await assert.rejects(edit(last, { finish: 'gold', goldStyle: 'unknown' }))
  last = await edit(last, {
    finish: 'gold',
    goldStyle: 'Rose gold',
    lightAngle: 311,
    effectRoughness: 68,
    effectDepth: 22,
    effectScale: 107,
  })
  assert.deepEqual(last.settings.studio?.layers?.[1].lighting, {
    angle: 311,
    depth: 22,
    roughness: 68,
    alloy: 2,
  })
  last = await edit(last, { effectMode: 'classic' })
  assert.equal(last.settings.studio?.layers?.[1].lighting, undefined)
  assert.equal(last.settings.studio?.layers?.[1].scale, undefined)
  await assert.rejects(edit(last, { effectRoughness: 41 }))
  last = await edit(last, { effectStrength: 63 })
  assert.equal(last.settings.studio?.layers?.[1].lighting, undefined)
  last = await edit(last, { effectMode: 'studio' })
  assert.deepEqual(last.settings.studio?.layers?.[1].lighting, defaultLighting('gold'))
  assert.equal(last.svgObjectCount, 1)
  last = await edit(last, { selectionObjects: [1] })
  assert.deepEqual(last.settings.studio?.layers?.[1].samples, [{ tool: 'object', object: 0, subtract: 0 }])
  last = await edit(last, {
    effectMix: [
      { finish: 'glitter', strength: 65 },
      { finish: 'cracked', strength: 84 },
    ],
  })
  const mixed = last.settings.studio?.layers?.[1].mix
  assert.deepEqual(mixed, [
    { finish: 'glitter', strength: 65, scale: 100 },
    { finish: 'cracked', strength: 84, scale: 100 },
  ])
  await assert.rejects(edit(last, { effectMode: 'classic' }), /invalid_patch/)
  await assert.rejects(edit(last, { effectMix: [{ finish: 'gold', strength: 70 }] }), /invalid_patch/)
  await assert.rejects(
    edit(last, { effectMix: [{ finish: 'neon', strength: 70, goldStyle: 'Rose gold' }] }),
    /invalid_patch/,
  )
  last = await edit(last, { effectDepth: 91 })
  assert.deepEqual(last.settings.studio?.layers?.[1].mix, mixed)
  last = await edit(last, { effectMix: [] })
  assert.equal(last.settings.studio?.layers?.[1].mix, undefined)
  assert.equal((await post('project/revoke')).status, 200)
  await grant('variants\nCoast Club\n')
  const allow = await search()
  assert(allow.canCreateVariants)
  for (const name of ['', ' ', 'bad\nlabel', 'x'.repeat(65)])
    await assert.rejects(run('variant', { ...target(allow), name }), /invalid_arguments/)
  for (const id of [2,3])
    await assert.rejects(run('variant', { ...target(allow, id), name: 'Denied' }), /not_found/)
  const copy = await run('variant', { ...target(allow), name: 'Cobre' })
  assert.notEqual(copy.designId, 1)
  await assert.rejects(run('variant', { ...target(allow), name: 'Repeat' }), /stale/)
  await assert.rejects(run('variant', { ...target(copy), name: 'cobre' }), /request_rejected/)
  const changedCopy = await run('edit', { ...target(copy, copy.designId), changes: { width: 76.2 } })
  assert.equal(changedCopy.settings.width, 76.2)
  assert.equal((await run('inspect', target(changedCopy))).settings.width, 50.8)
  const before = await search()
  assert(before.items.some((item) => item.designId === copy.designId && item.label === 'Cobre'))
  const configure=await run('garment_configure',{...target(before),changes:{model:'hood-1',size:'XL',color:'#223344'}})
  assert.equal(configure.settings.garment?.chest,645)
  const add=(sourceDesignId:number)=>run('garment_add_placement',{...target(configure),changes:{zone:'left',width:53,sourceDesignId}})
  await assert.rejects(add(2),/not_found/)
  await assert.rejects(add(3),/not_found/)
  await assert.rejects(add(1),/invalid_patch/)
  const placed=await add(copy.designId)
  assert.equal(placed.settings.garment?.externalWidth,53)
  assert.equal(placed.settings.width,50.8)
  const duplicate=await run('garment_add_placement',{...target(placed),changes:{zone:'right',fromZone:'left',width:68}})
  assert.equal(duplicate.settings.garment?.artwork?.left,duplicate.settings.garment?.artwork?.right)
  const move=await run('garment_update_placement',{...target(duplicate),changes:{zone:'left',below:80,offset:-10}})
  assert.equal(move.settings.garment?.below,80)
  await assert.rejects(run('garment_remove_placement',{...target(duplicate),changes:{zone:'left'}}),/stale/)
  const removed=await run('garment_remove_placement',{...target(move),changes:{zone:'left'}})
  assert(!removed.settings.garment?.artwork?.left)
  const back=await run('undo',target(removed))
  assert.equal(back.settings.garment?.artwork?.left,placed.settings.garment?.artwork?.left)
  console.log('PASS project garment, scoped copies, independent placements, stale refusal and undo')
  console.log('PASS Project variants require a separate grant, reject stale or unrelated designs and edit independently')
  await host.close()
  host = await fixture(host.dir)
  await assert.rejects(search(), /not_authorized/)
  await grant('read\nCoast Club\n')
  await assert.rejects(run('inspect', target(before)), /not_authorized/)
  const restored=await run('inspect',target(await search()))
  assert.equal(restored.settings.width,50.8)
  assert.equal(restored.settings.garment?.artwork?.left,placed.settings.garment?.artwork?.left)
  await assert.rejects(run('garment_configure',{...target(restored),changes:{size:'XS'}}),/not_authorized/)
  console.log(
    'PASS project scope, single-use import, native dimensions, saved AI history, conflicts, mid-edit revocation, restart and recovery without a tab',
  )
} finally {
  await host.close()
}
