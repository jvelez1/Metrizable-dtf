import { execFileSync, spawn } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { setTimeout as wait } from 'node:timers/promises'

export async function fixture() {
  const target = execFileSync(
    'cargo',
    ['test', '--offline', '--locked', '--bin', 'romy-dtf', '--no-run', '--message-format=json'],
    { encoding: 'utf8' },
  )
    .trim()
    .split('\n')
    .map((s) => JSON.parse(s))
    .find((t) => t.executable)
  const dir = mkdtempSync(join(tmpdir(), 'romy-mcp-'))
  process.on('exit', () => rmSync(dir, { recursive: true, force: true }))
  const host = spawn(target.executable, ['--exact', 'tests::stdio_fixture', '--ignored', '--nocapture'], {
    env: { ...process.env, ROMY_DTF_TEST_DATA: dir },
    stdio: ['pipe', 'pipe', 'inherit'],
  })
  const stream = host.stdout[Symbol.asyncIterator]()
  let buf = Buffer.alloc(0)
  async function take(n) {
    const chunks = [buf]
    let length = buf.length
    while (length < n) {
      const { value, done } = await stream.next()
      assert(!done)
      chunks.push(value)
      length += value.length
    }
    const all = Buffer.concat(chunks)
    buf = all.subarray(n)
    return all.subarray(0, n)
  }
  let greeting = ''
  while (!greeting.endsWith('READY\n')) greeting += await take(1)
  let queue = Promise.resolve()
  const request = (path, init = {}, adapter = false) => {
    const task = queue.then(async () => {
      const u = new URL(path, 'http://127.0.0.1:3847')
      assert.equal(u.origin, 'http://127.0.0.1:3847')
      const body = Buffer.from(await new Blob([init.body ?? '']).arrayBuffer())
      const auth = adapter ? 'MCP ' + 'a'.repeat(64) : init.headers.Authorization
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
      host.stdin.write(size)
      host.stdin.write(req)
      const header = await take(6)
      const data = await take(header.readUInt32LE(2))
      if (process.env.DEBUG_MCP) console.log(path, body.length, header.readUInt16LE(), data.length)
      return new Response(data, { status: header.readUInt16LE() })
    })
    queue = task.catch(() => {})
    return task
  }
  const op = async (name, body = '') => {
    const res = await request('/api/share/' + name, { method: 'POST', body }, true)
    const result = await res.text()
    assert.equal(res.status, 200, name + ' ' + result.slice(0, 100))
    return JSON.parse(result)
  }
  async function close() {
    const done = once(host, 'exit')
    host.stdin.end()
    await done
  }
  return { request, op, close }
}

export async function exercise({ w, host, button, click, files, until }) {
  const { op } = host
  click('MCP')
  click('Start pairing')
  await until(() => w.document.body.textContent.includes('within two minutes'))
  const code = (await op('connect')).compare
  await until(() => button('Share measurements'))
  assert(w.document.body.textContent.includes(code))
  click('Share measurements')
  await until(() => button('MCP · ON'))
  async function settled() {
    for (let i = 0; i < 35; i++) {
      const state = await op('state')
      if (state.render !== 'pending' && state.save !== 'pending') return state
      await wait(150)
    }
    throw Error('editor did not settle')
  }
  const target = (s) => [s.documentId, s.sequence, s.revision].join(' ')
  const first = await op('state')
  assert.equal(first.settings.width, 280)
  const base = target(first)
  const proposal = await op('propose', base + '\n25400 - - - - - - 7 1 - - - - - - 1 60 5 - - - 400 30 - 7')
  await until(() => button('MCP · 1'))
  click('MCP · 1')
  assert(!button('Apply and save'))
  assert.equal((await op('state')).revision, '1000')
  await op('apply', base + '\n' + proposal.proposalId)
  await until(() => button('Apply and save') && !button('Apply and save').disabled)
  click('Apply and save')
  await until(() => button('MCP · ON') && !w.document.querySelector('dialog[open]'))
  assert.equal((await op('status', proposal.proposalId)).status, 'applied')
  await wait(1200)
  const after = await op('state')
  assert.equal(after.revision, '1001')
  assert.equal(after.settings.width, 25.4)
  const { shape, clean, shadows, highlights, dot, wear, seed } = after.settings
  assert.deepEqual([shape, clean, shadows, highlights, dot, wear, seed], ['stochastic', true, 60, 5, 0.4, 30, 7])
  assert.equal((await op('measure', target(after))).widthPx, 300)
  const exp = await op('export', target(after))
  await until(() => button('MCP · 1'))
  click('MCP · 1')
  assert.equal(files.size, 0)
  w.document.querySelector('dialog[open] .primary').click()
  await until(() => files.size === 1)
  const [name, blob] = [...files][0]
  assert.equal((await op('status', exp.proposalId)).status, 'generated')
  files.clear()
  click('Export PNG')
  await wait(5)
  click('Download PNG')
  await until(() => files.has(name))
  assert.deepEqual(Buffer.from(await files.get(name).arrayBuffer()), Buffer.from(await blob.arrayBuffer()))
  for (const [action, width, revision] of [
    ['undo', 280, '1002'],
    ['redo', 25.4, '1003'],
  ]) {
    const state = await settled()
    const request = await op(action, target(state))
    await until(() => button('MCP · 1'))
    click('MCP · 1')
    await until(() => button('Apply and save') && !button('Apply and save').disabled)
    click('Apply and save')
    await until(() => button('MCP · ON') && !w.document.querySelector('dialog[open]'))
    assert.equal((await op('status', request.proposalId)).status, 'applied')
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
