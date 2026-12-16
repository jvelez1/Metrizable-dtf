import { execFileSync, spawn } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { setTimeout as wait } from 'node:timers/promises'
import type { DOMWindow } from 'jsdom'
import type { Settings } from '../src/model'

// The share protocol speaks JSON over the editor's HTTP API. These are the only
// replies this fixture reads, declared once here instead of at every call site.
export type ShareState = {
  documentId: string
  sequence: number
  revision: string
  settings: Settings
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

export async function fixture() {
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
  const dir = mkdtempSync(join(tmpdir(), 'romy-mcp-'))
  process.on('exit', () => rmSync(dir, { recursive: true, force: true }))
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
      let auth = 'MCP ' + 'a'.repeat(64)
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
    const done = once(host, 'exit')
    stdin.end()
    await done
  }
  return { request, op, close }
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
  assert.deepEqual([shape, clean, shadows, highlights, dot, wear, seed], ['stochastic', true, 60, 5, 0.4, 30, 7])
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
