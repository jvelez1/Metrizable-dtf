import { execFileSync, spawn } from 'node:child_process'
import { mkdtempSync, rmSync, readFileSync, readdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { setTimeout as wait } from 'node:timers/promises'
import type { DOMWindow } from 'jsdom'
import { PNG } from 'pngjs'
import type { Settings } from '../src/model'

// The share protocol speaks JSON over the editor's HTTP API. These are the only
// replies this fixture reads, declared once here instead of at every call site.
export type ShareState = {
  documentId: string
  sequence: string
  live: boolean
  revision: string
  settings: Settings
  studio?: {
    svgObjectCount: number
    layers: {
      finish: string
      effectLayer: number
      goldStyle?: string
      selectionObjects?: number[]
      effectMix?: { finish: string; strength: number; scale: number; goldStyle?: string }[]
    }[]
  }
  render?: string
  save?: string
}
export type ShareProposal = { proposalId: string; compare?: string }
export type ShareStatus = { status: string }
export type ShareMeasurement = { widthPx: number; heightPx: number }
export type ShareConnection = { compare: string }

type HostInit = { method?: string; body?: BlobPart; headers?: { Authorization?: string } }
type CargoMessage = { executable?: string | null }

export type Host = Awaited<ReturnType<typeof fixture>>

export async function fixture(root?:string) {
  const target = execFileSync(
    'cargo',
    ['test', '--offline', '--locked', '--bin', 'romy-dtf', '--no-run', '--message-format=json'],
    { encoding: 'utf8' },
  )
    .trim()
    .split('\n')
    .map((s): CargoMessage => JSON.parse(s))
    .find((t) => t.executable)
  assert(target?.executable, 'cargo did not report a test executable')
  const dir = root??mkdtempSync(join(tmpdir(), 'romy-mcp-'))
  if(!root)process.on('exit', () => rmSync(dir, { recursive: true, force: true }))
  const host = spawn(target.executable, ['--exact', 'tests::stdio_fixture', '--ignored', '--nocapture'], {
    env: { ...process.env, ROMY_DTF_TEST_DATA: dir },
    stdio: ['pipe', 'pipe', 'inherit'],
  })
  assert(host.stdout && host.stdin, 'the host must expose piped stdio')
  const { stdout, stdin } = host
  const stream = stdout[Symbol.asyncIterator]()
  let buf = Buffer.alloc(0)
  async function take(n: number): Promise<Buffer<ArrayBuffer>> {
    const chunks: Uint8Array[] = [buf]
    let length = buf.length
    while (length < n) {
      const { value, done } = await stream.next()
      assert(!done)
      const chunk: Buffer = value
      chunks.push(chunk)
      length += chunk.length
    }
    const all = Buffer.concat(chunks)
    buf = all.subarray(n)
    return all.subarray(0, n)
  }
  let greeting = ''
  while (!greeting.endsWith('READY\n')) greeting += (await take(1)).toString()
  let queue: Promise<unknown> = Promise.resolve()
  const request = (path: string, init: HostInit = {}, adapter = false): Promise<Response> => {
    const task = queue.then(async () => {
      const u = new URL(path, 'http://127.0.0.1:3847')
      assert.equal(u.origin, 'http://127.0.0.1:3847')
      const body = Buffer.from(await new Blob([init.body ?? '']).arrayBuffer())
      let auth = init.headers?.Authorization ?? 'MCP ' + 'a'.repeat(64)
      if (!adapter) {
        assert(init.headers?.Authorization, 'the editor must send an Authorization header')
        auth = init.headers.Authorization
      }
      const req = Buffer.concat([
        Buffer.from(
          (init.method || 'GET') +
            ' ' +
            u.pathname +
            ' HTTP/1.1\r\nHost: ' +
            (adapter ? '127.0.0.1:8080' : u.host + '\r\nOrigin: ' + u.origin) +
            '\r\nAuthorization: ' +
            auth +
            '\r\nContent-Length: ' +
            body.length +
            '\r\n\r\n',
        ),
        body,
      ])
      const size = Buffer.alloc(4)
      size.writeUInt32LE(req.length)
      if (stdin.writableEnded) throw Error('Fixture closed')
      stdin.write(size)
      stdin.write(req)
      const header = await take(6)
      const data = await take(header.readUInt32LE(2))
      if (process.env.DEBUG_MCP) console.log(path, body.length, header.readUInt16LE(), data.length)
      return new Response(data, { status: header.readUInt16LE() })
    })
    queue = task.catch(() => {})
    return task
  }
  // The reply is the editor's own JSON for this operation. The caller names the
  // shape it expects and asserts on it immediately afterwards.
  const op = async <T>(name: string, body = ''): Promise<T> => {
    const res = await request('/api/share/' + name, { method: 'POST', body }, true)
    const result = await res.text()
    assert.equal(res.status, 200, name + ' ' + result.slice(0, 100))
    return JSON.parse(result) as T
  }
  async function close() {
    await queue
    const done = once(host, 'exit')
    stdin.end()
    await done
  }
  return { request, op, close, dir }
}

export type Harness = {
  w: DOMWindow
  host: Host
  button: (label: string) => HTMLButtonElement | undefined
  click: (label: string) => void
  files: Map<string, Blob>
  until: (fn: () => boolean) => Promise<void>
}

export async function exercise({ w, host, button, click, files, until }: Harness) {
  const { op } = host
  click('MCP')
  click('Start pairing')
  await until(() => w.document.body.textContent!.includes('within two minutes'))
  const code = (await op<ShareConnection>('connect')).compare
  await until(() => !!button('Share measurements'))
  assert(w.document.body.textContent!.includes(code))
  click('Share measurements')
  await until(() => !!button('MCP · ON'))
  async function settled() {
    for (let i = 0; i < 35; i++) {
      const state = await op<ShareState>('state')
      if (state.render !== 'pending' && state.save !== 'pending') return state
      await wait(150)
    }
    throw Error('editor did not settle')
  }
  const target = (s: ShareState) => [s.documentId, s.sequence, s.revision].join(' ')
  const first = await op<ShareState>('state')
  assert.equal(first.settings.width, 280)
  const base = target(first)
  const proposal = await op<ShareProposal>(
    'propose',
    base + '\n25400 - - - - - - 7 1 - - - - - - 1 60 5 - - - 400 30 - 7',
  )
  await until(() => !!button('MCP · 1'))
  click('MCP · 1')
  assert(!button('Apply and save'))
  assert.equal((await op<ShareState>('state')).revision, '1000')
  await op('apply', base + '\n' + proposal.proposalId)
  await until(() => button('Apply and save')?.disabled === false)
  click('Apply and save')
  await until(() => !!button('MCP · ON') && !w.document.querySelector('dialog[open]'))
  assert.equal((await op<ShareStatus>('status', proposal.proposalId)).status, 'applied')
  await wait(1200)
  const after = await op<ShareState>('state')
  assert.equal(after.revision, '1001')
  assert.equal(after.settings.width, 25.4)
  const { shape, clean, shadows, highlights, dot, wear, seed } = after.settings
  assert.deepEqual(
    [shape, clean, shadows, highlights, dot, wear, seed],
    ['stochastic', true, 60, 5, 0.4, 30, 7],
  )
  assert.equal((await op<ShareMeasurement>('measure', target(after))).widthPx, 300)
  const exp = await op<ShareProposal>('export', target(after))
  await until(() => !!button('MCP · 1'))
  click('MCP · 1')
  assert.equal(files.size, 0)
  const confirm = w.document.querySelector<HTMLElement>('dialog[open] .primary')
  assert(confirm, 'the export dialog must offer a primary action')
  confirm.click()
  await until(() => files.size === 1)
  const [name, blob] = [...files][0]!
  assert.equal((await op<ShareStatus>('status', exp.proposalId)).status, 'generated')
  files.clear()
  click('Export PNG')
  await wait(5)
  click('Download PNG')
  await until(() => files.has(name))
  assert.deepEqual(Buffer.from(await files.get(name)!.arrayBuffer()), Buffer.from(await blob.arrayBuffer()))
  for (const [action, width, revision] of [
    ['undo', 280, '1002'],
    ['redo', 25.4, '1003'],
  ] as const) {
    const state = await settled()
    const request = await op<ShareProposal>(action, target(state))
    await until(() => !!button('MCP · 1'))
    click('MCP · 1')
    await until(() => button('Apply and save')?.disabled === false)
    click('Apply and save')
    await until(() => !!button('MCP · ON') && !w.document.querySelector('dialog[open]'))
    assert.equal((await op<ShareStatus>('status', request.proposalId)).status, 'applied')
    await wait(400)
    const changed = await settled()
    assert.equal(changed.revision, revision)
    assert.equal(changed.settings.width, width)
  }
  click('MCP · ON')
  click('Stop sharing')
  await wait(50)
  await assert.rejects(op('state'), /not_shared/)
  console.log(
    'PASS editor pairing, edit approval, revision, native render, identical manual and requested PNG, undo, redo, revocation',
  )
}

// Real inline editor worker, native render, HTTP parser and isolated export folder.
export async function exerciseLive({ w, host, button, click, files, until }: Harness) {
  const { op, dir } = host
  const get = () => op<ShareState>('state')
  const target = (s: ShareState) => [s.documentId, s.sequence, s.revision].join(' ')
  async function settled(id: string, version: string) {
    for (let n = 0; n < 80; n++) {
      const result = await op<ShareStatus>('status', id)
      if (result.status === 'applied') {
        const s = await get().catch(() => undefined)
        if (s && s.revision === version && s.render !== 'pending' && s.save === 'saved') return s
      }
      await wait(100)
    }
    throw Error('Live edit did not settle')
  }
  await until(() => !!button('MCP · Live'))
  assert.equal((await op<ShareStatus>('connect')).status, 'live')
  const first = await get()
  assert.equal(first.live, true)
  const base = target(first)
  const edit = base + '\n25400 - 30 22 25 - - 0 - - - 1 1 - - - - - - - - - 40 - -'
  const width = w.document.querySelector<HTMLInputElement>('input[aria-label="Width"]')
  assert(width)
  width.focus()
  const { proposalId } = await op<ShareProposal>('edit', edit)
  await wait(550)
  assert.equal((await op<ShareStatus>('status', proposalId)).status, 'requested')
  assert.equal(width.value, '280')
  width.blur()
  const next = await settled(proposalId, '1001')
  assert.deepEqual([next.settings.width, next.settings.wear, next.settings.lpi], [25.4, 40, 30])
  assert.equal(w.document.querySelector('input[aria-label="Width"]')?.getAttribute('type'), 'text')
  assert.equal(w.document.querySelector<HTMLInputElement>('input[aria-label="Width"]')?.value, '25.4')
  assert(!w.document.querySelector('dialog[open]'))
  await assert.rejects(op('edit', edit), /stale/)
  await assert.rejects(op('preview', target(next)), /share_preview_in_editor/)
  const undo = await op<ShareProposal>('undo', target(next))
  const prior = await settled(undo.proposalId, '1002')
  assert.equal(prior.settings.width, 280)
  const redo = await op<ShareProposal>('redo', target(prior))
  const restored = await settled(redo.proposalId, '1003')
  assert.equal(restored.settings.width, 25.4)
  const saved=await host.request('/api/current',{headers:{Authorization:'Bearer fixture'}})
  assert.equal(saved.status,200)
  const bytes=Buffer.from(await saved.arrayBuffer()).subarray(8)
  const metadata = JSON.parse(bytes.subarray(10, 10 + bytes.readUInt32BE(6)).toString())
  assert.deepEqual(metadata.aiSteps, [1])
  const exported = await op<ShareProposal>('export', target(restored))
  const file = 'RomyDTF-' + exported.proposalId + '.png'
  await until(() => readdirSync(dir).includes(file))
  const actual = readFileSync(join(dir, file))
  const png = PNG.sync.read(actual, { checkCRC: true })
  assert.deepEqual([png.width, png.height], [300, 343])
  assert.equal((await op<ShareStatus>('status', exported.proposalId)).status, 'generated')
  assert.equal((await op<ShareProposal>('export', target(restored))).proposalId, exported.proposalId)
  assert.equal(files.size, 0)
  assert(!w.document.querySelector('dialog[open]'))
  click('Export PNG')
  await until(() => button('Download PNG')?.disabled === false)
  click('Download PNG')
  await until(() => files.size === 1)
  assert.deepEqual(actual, Buffer.from(await [...files.values()][0].arrayBuffer()))
  assert.equal(readdirSync(dir).filter((name) => name.endsWith('.png')).length, 1)
  // Preserve a manual step between two runs of AI edits, even after undo/redo.
  width.value = '32'
  width.dispatchEvent(new w.Event('change', { bubbles: true }))
  async function manualStep() {
    for (let i = 0; i < 80; i++) {
      const current = await get().catch(() => undefined)
      if (current?.revision === '1004' && current.render !== 'pending' && current.save === 'saved') return current
      await wait(100)
    }
    throw Error('Manual width did not settle')
  }
  const manual = await manualStep()
  assert.equal(manual.settings.width, 32)
  const patch = edit.slice(base.length)
  const change1 = await op<ShareProposal>('edit', target(manual) + patch)
  const step = await settled(change1.proposalId, '1005')
  const change2 = await op<ShareProposal>('edit', target(step) + patch.replace('25400', '50800'))
  await settled(change2.proposalId, '1006')
  click('MCP · Live')
  await until(() => button('Undo AI edits (2)')?.disabled === false)
  click('Undo AI edits (2)')
  await until(() => width.value === '32')
  await until(() => !w.document.querySelector('dialog[open]'))
  click('MCP · Live')
  click('Pause Live')
  await until(() => !!button('MCP'))
  await assert.rejects(op('state'), /not_shared/)
  click('MCP')
  click('Resume Live')
  await until(() => !!button('MCP · Live'))
  assert.notEqual((await get()).documentId, first.documentId)
  await assert.rejects(op('export', target(restored)), /stale/)
  const previous = await get()
  width.value = '47'
  width.dispatchEvent(new w.Event('change', { bubbles: true }))
  click('Workspace')
  await until(() => !!w.document.querySelector('dialog.desk[open]'))
  await assert.rejects(op('state'), /not_shared/)
  await until(() => button('Open Low Tide.svg')?.disabled === false)
  click('Back to editor')
  await until(() => !!button('MCP · Live'))
  assert.equal(width.value, '47')
  click('Workspace')
  await until(() => !!w.document.querySelector('dialog.desk[open]'))
  await until(() => button('Open Low Tide.svg')?.disabled === false)
  click('Open Low Tide.svg')
  await until(
    () =>
      !w.document.querySelector('dialog.desk[open]') &&
      !!button('MCP · Live') &&
      w.document.querySelector('.local')?.textContent?.trim() === 'Saved locally',
  )
  const switched = await get()
  assert.equal(switched.settings.width, 240)
  assert.notEqual(switched.documentId, previous.documentId)
  await assert.rejects(op('undo', target(previous)), /stale/)
  click('Workspace')
  await until(() => !!w.document.querySelector('dialog.desk[open]'))
  await until(() => button('Open Circuit 08.svg')?.disabled === false)
  click('Open Circuit 08.svg')
  await until(
    () => !!button('MCP · Live') && w.document.querySelector('.local')?.textContent?.trim() === 'Saved locally',
  )
  const circuit = await get()
  assert.deepEqual(circuit.studio, { svgObjectCount: 4, layers: [] })
  const version = (n: number) => String(BigInt(circuit.revision) + BigInt(n))
  const print = ['25400', ...Array(24).fill('-')].join(' ')
  const row = (index: number, finish: number, ids: number[], gold = '-') => {
    const tokens = Array<string>(22).fill('-')
    tokens[0] = String(index)
    tokens[4] = String(finish)
    tokens[9] = gold
    ids.forEach((value, i) => {
      tokens[14 + i] = String(value)
    })
    return tokens.join(' ')
  }
  const rose = row(1, 1, [2], '2')
  const compose = (...rows: string[]) => target(circuit) + '\n' + [print, ...rows].join(' ')
  await assert.rejects(op('edit', compose(rose, row(2, 7, [5]))), /invalid_patch/)
  await assert.rejects(op('propose', compose(rose)), /invalid_patch/)
  // Invalid second layer (gold style on chrome) reaches semantic validation in the editor.
  const refused = await op<ShareProposal>('edit', compose(rose, row(2, 7, [3], '2')))
  for (let i = 0; i < 40; i++) {
    if ((await op<ShareStatus>('status', refused.proposalId)).status === 'declined') break
    await wait(50)
  }
  assert.equal((await op<ShareStatus>('status', refused.proposalId)).status, 'declined')
  const intact = await get()
  assert.equal(target(intact), target(circuit))
  assert.deepEqual(intact.studio, circuit.studio)
  click('Effects')
  // The first layer combines three finishes. Other layers keep independent masks.
  const plainRow = Array(13).fill('-').join(' ')
  const design = compose(
    rose + ' 2 9 75 110 0 10 70 100 0 - - - -',
    row(2, 7, [3]) + ' ' + plainRow,
    row(3, 13, [1, 4]) + ' ' + plainRow,
  )
  const applied = await op<ShareProposal>('edit', design)
  const finished = await settled(applied.proposalId, version(1))
  assert.deepEqual(
    finished.studio?.layers.map((l) => [l.effectLayer, l.finish, l.selectionObjects]),
    [
      [1, 'gold', [2]],
      [2, 'liquid', [3]],
      [3, 'embroidery', [1, 4]],
    ],
  )
  assert.equal(finished.studio?.layers[0].goldStyle, 'Rose gold')
  assert.deepEqual(finished.studio?.layers[0].effectMix, [
    { finish: 'glitter', strength: 75, scale: 110 },
    { finish: 'puff', strength: 70, scale: 100 },
  ])
  assert.equal(finished.studio?.layers[1].effectMix, undefined)
  assert.equal(button('Embroidery')?.getAttribute('aria-pressed'), 'true')
  assert.equal(w.document.querySelector('[aria-label="Layer 3"]')?.getAttribute('aria-pressed'), 'true')
  await assert.rejects(op('edit', design), /stale/)
  const undoAll = await op<ShareProposal>('undo', target(finished))
  const plain = await settled(undoAll.proposalId, version(2))
  assert.deepEqual(plain.studio, circuit.studio)
  assert.equal(plain.settings.width, circuit.settings.width)
  const redoAll = await op<ShareProposal>('redo', target(plain))
  const again = await settled(redoAll.proposalId, version(3))
  assert.deepEqual(again.studio, finished.studio)
  const out = await op<ShareProposal>('export', target(again))
  const result = 'RomyDTF-' + out.proposalId + '.png'
  await until(() => readdirSync(dir).includes(result))
  const rendered = readFileSync(join(dir, result))
  const proof = PNG.sync.read(rendered, { checkCRC: true })
  assert.deepEqual([proof.width, proof.height], [300, 210])
  files.clear()
  click('Export PNG')
  await until(() => button('Download PNG')?.disabled === false)
  click('Download PNG')
  await until(() => files.size === 1)
  assert.deepEqual(rendered, Buffer.from(await [...files.values()][0].arrayBuffer()))
  console.log(
    'PASS Live Studio, atomic refusal, rose gold with glitter and puff, liquid chrome and embroidery, one undo/redo, identical PNG',
  )
  console.log(
    'PASS Workspace waits for autosave, returns without switching, suspends Live and rejects previous targets',
  )
  console.log(
    'PASS Live auto-connect, instant edit, saved AI history, undo/redo, identical PNG, duplicate suppression, pause, reconnect and stale refusal',
  )
}

export async function exerciseGarment({ w, host, button, click, files, until }: Harness, png: string) {
  const { op, dir } = host
  type State = ShareState & { garment: { model: string; size: string; zone: string; placements: { zone: string; width: number }[] } }
  const get = () => op<State>('state')
  const target = (s: State) => [s.documentId, s.sequence, s.revision].join(' ')
  async function apply(s: State, action: string, fields = '') {
    const id = (await op<ShareProposal>(action, target(s) + (fields ? '\n' + fields : ''))).proposalId
    for (let n = 0; n < 80; n++) {
      const result = await op<ShareStatus>('status', id)
      if (result.status === 'applied') {
        const next = await get().catch(() => undefined)
        if (next && next.revision !== s.revision && next.render !== 'pending' && next.save === 'saved') return next
      }
      await wait(100)
    }
    throw Error(action + ' failed to settle')
  }
  await until(() => !!button('MCP · Live'))
  const first = await get()
  const front = await apply(first, 'garment_configure', '2 4 1052688 - - -')
  assert.equal(front.garment.model, 'hood-1')
  assert.equal(front.garment.size, 'XL')
  await until(() => button('Apply placement')?.disabled === false)
  assert(w.document.querySelector('dialog[open][data-garment]'))
  const next = await apply(front, 'garment_add_placement', '2 53000 0 70 0')
  await until(() => button('Download print PNG')?.disabled === false)
  assert.deepEqual(next.garment.placements.map(p => [p.zone,p.width]), [['front',280],['left',53]])
  assert(!JSON.stringify(next).includes('Summit'))
  await assert.rejects(op('garment_remove_placement',target(front)+'\n0'),/stale/)
  await assert.rejects(op('garment_preview', target(next)), /share_preview_in_editor/)
  const consent = w.document.querySelector<HTMLInputElement>('dialog[data-garment] input[type=checkbox]')
  assert(consent && !consent.disabled)
  consent.click()
  for(let i=0;i<30;i++){
    const image=await host.request('/api/share/garment_preview',{method:'POST',body:target(next)},true)
    if(image.ok){ assert.equal(await image.text(),png); break }
    assert(i<29,'mockup not shared')
    await wait(100)
  }
  consent.click()
  await wait(350)
  await assert.rejects(op('garment_preview', target(next)), /share_preview_in_editor/)
  const proposal = await op<ShareProposal>('garment_export',target(next)+'\n2')
  const name = 'RomyDTF-' + proposal.proposalId + '.png'
  await until(() => readdirSync(dir).includes(name))
  const bytes = readFileSync(join(dir,name))
  assert.equal(PNG.sync.read(bytes).width,626)
  click('Download print PNG')
  await until(()=>files.size===1)
  assert.deepEqual(bytes,Buffer.from(await [...files.values()][0].arrayBuffer()))
  await until(()=>button('Apply placement')?.disabled===false)
  const tooLarge=await op<ShareProposal>('garment_update_placement',target(next)+'\n2 2000000 - - -')
  for(let i=0;i<30;i++){
    if((await op<ShareStatus>('status',tooLarge.proposalId)).status==='declined')break
    assert(i<29,'oversized placement was not declined')
    await wait(100)
  }
  assert.equal((await get()).revision,next.revision)
  const updated=await apply(next,'garment_update_placement','2 60000 - - -')
  const removed=await apply(updated,'garment_remove_placement','0')
  assert.equal(removed.garment.placements.length,1)
  assert.equal(removed.garment.placements[0].width,60)
  const restored=await apply(removed,'undo')
  assert.equal(restored.garment.placements.length,2)
  await until(()=>button('Apply placement')?.disabled===false)
  click('Burgundy')
  await wait(550)
  await assert.rejects(op('garment_remove_placement',target(restored)+'\n0'),/draft_pending/)
  console.log('PASS Live garment, two areas, consent and revocation, per-area PNG parity, undo and unsaved edits')
  // Exercise an actual cross-connector update. The active design is the saved
  // Summit sample. Project makes an independent variant and assigns it to a sleeve.
  const { execute } = await import('../mcp/project.mjs')
  Object.assign(globalThis, {DOMParser:w.DOMParser,XMLSerializer:w.XMLSerializer})
  const grant = await host.request('/api/project/grant', {
    method:'POST', headers:{Authorization:'Bearer fixture'}, body:'variants\nCoast Club\n',
  })
  assert.equal(grant.status,200)
  type ProjectReply = { grantId:string; revision:string; designId:number; items:{designId:number}[] }
  const run = (action:string, args:unknown): Promise<ProjectReply> => execute(action,args,(op,body)=>host.request('/api/project/'+op,{
    method:'POST',headers:{Authorization:'Project '+'c'.repeat(64)},body,
  },true),'target/release/romy-dtf')
  const {grantId,revision,items} = await run('search',{query:''})
  assert.equal(items.length,1)
  const designId=items[0].designId
  const variant = await run('variant',{grantId,revision,designId,name:'Alternative'})
  const edited = await run('edit',{grantId,revision:variant.revision,designId:variant.designId,changes:{wear:25}})
  const placed = await run('garment_update_placement',{
    grantId,revision:edited.revision,designId,changes:{zone:'left',width:41,sourceDesignId:variant.designId},
  })
  const field=()=>w.document.querySelector<HTMLInputElement>('dialog[data-garment] [aria-label="Print width"]')?.value
  await wait(1600)
  assert.equal(field(),'60','Project overwrote a local garment draft')
  const cancel = [...w.document.querySelectorAll('dialog[data-garment] button')].find(b=>b.textContent?.trim()==='Cancel')
  assert(cancel instanceof w.HTMLButtonElement)
  cancel.click()
  await until(()=>field()==='41' && button('Download print PNG')?.disabled===false)
  await until(()=>!!button('MCP · Live'))
  const external=await get()
  assert.equal(external.revision,placed.revision)
  assert(!JSON.stringify(external).includes('Alternative'))
  const sleeve=await op<ShareProposal>('garment_export',target(external)+'\n2')
  const file='RomyDTF-'+sleeve.proposalId+'.png'
  await until(()=>readdirSync(dir).includes(file))
  const output=readFileSync(join(dir,file))
  assert.equal(PNG.sync.read(output).width,484)
  files.clear()
  click('Download print PNG')
  await until(()=>files.size===1)
  assert.deepEqual(output,Buffer.from(await [...files.values()][0].arrayBuffer()))
  console.log('PASS Project variant reaches Live after cancelling a draft and exports the copied sleeve byte for byte')
}
