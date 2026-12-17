// Started by verify-live.sh with a disposable editor running in --network=none.
import assert from 'node:assert/strict'
import { JSDOM } from 'jsdom'
import { load, pack } from '../src/files'
import { spawn, execFileSync } from 'node:child_process'
import { once } from 'node:events'
import { createInterface } from 'node:readline'
import { readFileSync, writeFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { setTimeout as wait } from 'node:timers/promises'
import { join } from 'node:path'

// The tool replies this check reads back from the live adapter.
type ToolList = { tools: unknown[] }
type CallResult = { isError?: boolean; content: { text: string }[]; structuredContent: unknown }
type Pairing = { compare: string }
type Settings = { shape: string; shadows: number; wear: number }
type DocumentState = { documentId: string; sequence: number; settings: Settings }
type Measurement = { widthPx: number; heightPx: number }
type Preflight = { supplierVerified: boolean }
type Proposal = { proposalId: string }
type Status = { status: string }
type Batch = { status: string; processed: number }

const [, , root, id] = process.argv
assert(root && id, 'usage: live-test <scratch> <container>')
assert.match(id, /^[a-f0-9]{64}$/)
const key = '0'.repeat(64) + '.' + 'b'.repeat(64)
function editor(op: string, body = '') {
  // Keep the synthetic editor credential out of the MCP process.
  const js =
    "fetch('http://127.0.0.1:8080/api/share/'+process.argv[1],{method:'POST',headers:{Authorization:'Bearer '+process.argv[2]},body:process.argv[3]}).then(async r=>{if(!r.ok)process.exit(1);process.stdout.write(await r.text())})"
  return execFileSync(
    'podman',
    ['--connection', 'podman-machine-default', 'exec', id, 'node', '-e', js, op, key, body],
    { encoding: 'utf8', timeout: 8000 },
  )
}
type Call = <T>(name: string, params?: Record<string, unknown>, fail?: boolean) => Promise<T>

async function run(mode: string, args: string[], check: (call: Call) => Promise<void>) {
  const child = spawn('sh', [join(root, mode + '.sh'), ...args], { stdio: ['pipe', 'pipe', 'inherit'] })
  const done = once(child, 'close')
  assert(child.stdout && child.stdin, 'the launcher must expose piped stdio')
  const { stdout, stdin } = child
  const timer = setTimeout(() => child.kill('SIGKILL'), 65000)
  const lines = createInterface({ input: stdout })[Symbol.asyncIterator]()
  let seq = 0
  // Each method answers with its own documented result, named by the caller.
  async function send<T>(method: string, params: Record<string, unknown> = {}, notification = false) {
    const id = notification ? undefined : ++seq
    stdin.write(JSON.stringify({ jsonrpc: '2.0', method, id, params }) + '\n')
    if (notification) return undefined as T
    const line = await lines.next()
    assert(!line.done, method)
    const r: { id?: number; error?: unknown; result?: unknown } = JSON.parse(line.value)
    assert.equal(r.id, id)
    assert(!r.error, JSON.stringify(r.error))
    return r.result as T
  }
  try {
    await send('initialize', {
      protocolVersion: '2025-11-25',
      capabilities: {},
      clientInfo: { name: 'romy-test', version: '1' },
    })
    await send('notifications/initialized', {}, true)
    const { tools } = await send<ToolList>('tools/list')
    assert.equal(tools.length, mode === 'editor' ? 11 : mode === 'live' ? 18 : mode === 'project' ? 11 : 4)
    const call: Call = async <T>(name: string, params: Record<string, unknown> = {}, fail = false) => {
      const r = await send<CallResult>('tools/call', { name, arguments: params })
      const text = r.content[0]?.text ?? ''
      assert.equal(!!r.isError, fail, name + ' ' + text)
      return (fail ? text : r.structuredContent) as T
    }
    await check(call)
  } finally {
    stdin.end()
    const [exit] = await done
    clearTimeout(timer)
    assert.equal(exit, 0)
  }
}
let liveSnapshot = ''
let liveRevision = ''
await run('editor', [], async (call) => {
  assert.equal(await call<string>('document_state', {}, true), 'not_shared')
  editor('open')
  const { compare } = await call<Pairing>('session_pair')
  assert.equal(editor('poll'), compare)
  const revision = execFileSync(
    'podman',
    [
      '--connection',
      'podman-machine-default',
      'exec',
      id,
      'node',
      '-e',
      "fetch('http://127.0.0.1:8080/api/current',{headers:{Authorization:'Bearer '+'0'.repeat(64)}}).then(r=>r.arrayBuffer()).then(b=>process.stdout.write(String(new DataView(b).getBigUint64(0,true))))",
    ],
    { encoding: 'utf8', timeout: 8000 },
  )
  const snap =
    '1 ' + revision + ' 1 0 0 1 0 0 1 254000 127000 300 35 22 136 18 123456 35 7 60 5 80 330 12 300 45 3500 9'
  liveSnapshot = snap + ' 4 | -'
  liveRevision = revision
  editor('grant', compare + ' ' + snap)
  const { documentId, sequence, settings } = await call<DocumentState>('document_state')
  assert.deepEqual([settings.shape, settings.shadows, settings.wear], ['stochastic', 60, 45])
  const target = { documentId, sequence, revision }
  const size = await call<Measurement>('geometry_measure', target)
  assert.deepEqual([size.widthPx, size.heightPx], [3000, 1500])
  assert.equal((await call<Preflight>('preflight_run', target)).supplierVerified, false)
  assert.equal(await call<string>('preview_render', target, true), 'share_preview_in_editor')
  const { proposalId } = await call<Proposal>('commands_propose', {
    ...target,
    changes: { width: 280, black: true, wear: 20, dot: 0.4 },
  })
  await call('commands_apply', { ...target, proposalId })
  assert(editor('sync', snap).startsWith(proposalId + ' edit requested 280000 '))
  assert(editor('sync', snap).endsWith(' 400 20 - -'))
  editor('decline', proposalId)
  assert.equal((await call<Status>('request_status', { proposalId })).status, 'declined')
  editor('stop')
  assert.equal(await call<string>('document_state', {}, true), 'not_shared')
  console.log('PASS isolated editor stdio, pairing, measurements, proposal, refusal and revocation')
})
assert.equal(editor('live', liveSnapshot), 'active')
await run('live', [], async (call) => {
  const { documentId, sequence } = await call<DocumentState>('document_state')
  const target = { documentId, sequence, revision: liveRevision }
  const garment=await call<Proposal>('garment_configure',{...target,changes:{model:'hood-1',size:'XL',color:'#101010'}})
  assert.equal(editor('sync',liveSnapshot),garment.proposalId+' garment_configure requested 2 4 1052688 - - -')
  editor('decline',garment.proposalId)
  const { proposalId } = await call<Proposal>('commands_edit', {
    ...target,
    changes: { width: 350, wear: 40 },
  })
  assert(editor('sync', liveSnapshot).startsWith(proposalId + ' edit requested 350000 '))
  editor('decline', proposalId)
  const { studio } = await call<{ studio: unknown }>('document_state')
  assert.deepEqual(studio, { svgObjectCount: 4, layers: [] })
  const { proposalId: group } = await call<Proposal>('commands_edit', {
    ...target,
    changes: {
      effects: [
        { effectLayer: 1, selectionObjects: [2], finish: 'gold', goldStyle: 'Rose gold' },
        { effectLayer: 2, selectionObjects: [3], finish: 'liquid' },
        { effectLayer: 3, selectionObjects: [1, 4], finish: 'embroidery' },
      ],
    },
  })
  const rows = editor('sync', liveSnapshot).split(' ')
  assert.deepEqual(rows.slice(0, 3), [group, 'edit', 'requested'])
  assert.deepEqual(rows.slice(3, 28), Array(25).fill('-'))
  assert.equal(rows.length, 28 + 22 * 3)
  assert.equal(rows.slice(28, 50).join(' '), '1 - - - 1 - - - - 2 - - - - 2 - - - - - - -')
  assert.equal(rows[54], '7')
  assert.equal(rows[76], '13')
  assert.deepEqual(rows.slice(86, 88), ['1', '4'])
  editor('decline', group)
  const { proposalId: mix } = await call<Proposal>('commands_edit', {
    ...target,
    changes: { finish: 'embroidery', effectMix: [{ finish: 'gold', strength: 70, goldStyle: 'Rose gold' }] },
  })
  const combined = editor('sync', liveSnapshot).split(' ')
  assert.equal(combined[0], mix)
  assert.deepEqual(combined.slice(50, 55), ['1', '1', '70', '100', '2'])
  editor('decline', mix)
  const bad = { ...target, changes: { finish: 'chrome', selectionObjects: [5] } }
  assert.equal(await call<string>('commands_edit', bad, true), 'invalid_patch')
})
await run('live', [], async (call) => {
  assert.equal((await call<Status>('session_pair')).status, 'live')
  await call('document_state')
  editor('stop')
  assert.equal(await call<string>('document_state', {}, true), 'not_shared')
  console.log('PASS trusted Live stdio, immediate edits, grouped Studio effects, object bounds, reconnect and revocation')
})
const sha = (x: string) => createHash('sha256').update(x).digest('hex')
const svg =
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 2 1"><path fill="red" d="M0 0h1v1H0z"/></svg>'
const manifest = JSON.stringify({
  version: 1,
  items: [{ id: 'sample', file: 'demo.svg', sha256: sha(svg), settings: { width: 25.4 } }],
})
writeFileSync(join(root, 'input', 'demo.svg'), svg)
writeFileSync(join(root, 'input', 'manifest.json'), manifest)
await run('batch', [sha(manifest)], async (call) => {
  assert.equal((await call<Batch>('batch_inspect')).status, 'ready')
  let result = await call<Batch>('batch_run')
  while (result.status === 'running') {
    await wait(250)
    result = await call<Batch>('batch_status')
  }
  assert.equal(result.status, 'completed')
  assert.equal(result.processed, 1)
  assert.equal((await call<Batch>('batch_run')).status, 'completed')
  const bytes = readFileSync(join(root, 'output', 'sample.png'))
  assert.deepEqual([bytes.readUInt32BE(16), bytes.readUInt32BE(20)], [300, 150])
  console.log('PASS isolated batch stdio, fixed manifest, 300×150 output and repeat request')
})

// A synthetic owner stages a real checksummed project through the isolated host.
// Only the disposable project secret is mounted in the MCP client container.
function owner(action: 'grant' | 'revoke', input: Buffer) {
  const script =
    "fetch('http://127.0.0.1:8080/api/project/'+process.argv[1],{method:'POST',headers:{Authorization:'Bearer '+'0'.repeat(64)},body:require('node:fs').readFileSync(0)}).then(r=>{if(!r.ok)process.exit(1)})"
  execFileSync(
    'podman',
    ['--connection', 'podman-machine-default', 'exec', '-i', id, 'node', '-e', script, action],
    { input, timeout: 8000 },
  )
}
await run('project', [], async (call) => {
  type Scope = { grantId: string; revision: string }
  type Target = Scope & { designId: number }
  const { DOMParser, XMLSerializer } = new JSDOM('').window
  Object.assign(globalThis, { DOMParser, XMLSerializer })
  const doc = await load(
    'test.svg',
    new TextEncoder().encode(svg.replace('viewBox=', 'width="25.4mm" height="12.7mm" viewBox=')),
  )
  owner(
    'grant',
    Buffer.concat([Buffer.from('variants\nCoast Club\n'), Buffer.from(await (await pack(doc)).arrayBuffer())]),
  )
  const { grantId, revision } = await call<Scope>('project_search', { query: '' })
  const created = await call<Target>('project_import', { grantId, revision })
  const edited = await call<Target>('project_edit', { ...created, changes: { width: 25.4, black: true } })
  assert.equal(await call<string>('project_undo', created, true), 'stale')
  const target = { grantId, revision: edited.revision, designId: created.designId }
  assert.deepEqual((await call<{ output: Measurement }>('project_inspect', target)).output, {
    widthPx: 300,
    heightPx: 150,
  })
  const copy = await call<Target>('project_variant', { ...target, name: 'Silver' })
  assert.notEqual(copy.designId, target.designId)
  assert.deepEqual((await call<{ output: Measurement }>('project_inspect', copy)).output, {widthPx: 300, heightPx: 150})
  const placement=await call<Target>('project_garment_add_placement',{grantId,revision:copy.revision,designId:target.designId,changes:{zone:'left',width:53,sourceDesignId:copy.designId}})
  assert.equal((await call<{settings:{garment:{externalWidth:number}}}>('project_inspect',{grantId,designId:target.designId,revision:placement.revision})).settings.garment.externalWidth,53)
  owner('revoke', Buffer.alloc(0))
  assert.equal(await call<string>('project_search', { query: '' }, true), 'not_authorized')
  console.log('PASS isolated project stdio, scoped import, native dimensions, conflict and revocation')
})
