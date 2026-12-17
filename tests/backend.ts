// Issue #5 acceptance: authorization of the local service, and native export against file-mode WASM.
// Run after `npm run verify` with: node --import tsx tests/backend.ts
// By default it starts the service's own socket loop from engine/src/main.rs on a free loopback port.
// For the real container set ROMY_DTF_KEY_FILE to its launch key file, and ROMY_DTF_PORT if it is not 3847.
// The script saves projects, so it refuses a container that already holds one. Use an isolated volume.
import { chromium } from 'playwright'
import { spawn } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import http from 'node:http'
import net from 'node:net'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { setTimeout as wait } from 'node:timers/promises'
import { pathToFileURL } from 'node:url'
import assert from 'node:assert/strict'
import { PNG } from 'pngjs'
import type { ChildProcessWithoutNullStreams } from 'node:child_process'
import type { OutgoingHttpHeaders, IncomingHttpHeaders } from 'node:http'
import type { Browser } from 'playwright'
import { pack } from '../src/files'
import {
  defaultLighting, hasFinish, materials, maxLayers, maxMix, maxPoints, maxSamples,
  mixable, mixPart, studioBytes, type Layer,
} from '../src/studio'
import { base, header, headerBytes, patternBytes, patternSide, patternText, rust, shapes } from '../src/model'
import type { Settings } from '../src/model'
import { insertChunk } from './png-fixture.mjs'
import { loadEngine, sourceOf } from './support'

type CallOptions = { headers?: OutgoingHttpHeaders; body?: string | Uint8Array }
type Reply = { status: number; headers: IncomingHttpHeaders; body: Buffer }
type Refusal = [status: number, method: string, path: string, options?: CallOptions]

const pass = (text: string) => console.log('PASS', text)
const container = process.env.ROMY_DTF_KEY_FILE
const dir = mkdtempSync(join(tmpdir(), 'romy-dtf-backend-'))
const key = container ? readFileSync(container, 'utf8').trim() : randomBytes(32).toString('hex')
// Everything the service or the browser writes. Searched for the key at the end.
const written: (Buffer | string)[] = []
let server: ChildProcessWithoutNullStreams | undefined,
  browser: Browser | undefined,
  port = Number(process.env.ROMY_DTF_PORT ?? 3847)
if (!container) {
  writeFileSync(join(dir, 'key'), key, { mode: 0o600 })
  server = spawn(
    'cargo',
    'test --release --locked --offline --bin romy-dtf -- --ignored --exact tests::local_server --nocapture'.split(' '),
    {
      stdio: ['pipe', 'pipe', 'pipe'],
      env: { ...process.env, ROMY_DTF_TEST_KEY: join(dir, 'key'), ROMY_DTF_TEST_DATA: dir },
    },
  )
  const started = server
  started.stderr.on('data', (b: Buffer) => written.push(b))
  port = await new Promise<number>((done, fail) => {
    started.stdout.on('data', (b: Buffer) => {
      written.push(b)
      const found = /listening (\d+)/.exec(String(b))
      if (found?.[1]) done(Number(found[1]))
    })
    started.on('error', fail)
    started.on('exit', () => fail(Error(written.join(''))))
  })
}
const host = '127.0.0.1:3847',
  bearer = { Authorization: 'Bearer ' + key }
function call(method: string, path: string, { headers = bearer, body }: CallOptions = {}): Promise<Reply> {
  return new Promise<Reply>((done, fail) => {
    const r = http.request({ port, host: '127.0.0.1', method, path, agent: false, headers: { Host: host, ...headers } })
    r.on('error', fail)
    r.on('response', async (res) => {
      const parts: Buffer[] = []
      for await (const part of res) parts.push(part)
      done({ status: res.statusCode ?? 0, headers: res.headers, body: Buffer.concat(parts) })
    })
    r.end(body)
  })
}
// Bytes no HTTP client would send. Resolves with the status, or null without a reply.
function raw(text: string | Uint8Array, body: string | Uint8Array = ''): Promise<number | null> {
  return new Promise<number | null>((done) => {
    const socket = net.connect(port, '127.0.0.1'),
      parts: Buffer[] = []
    socket.on('data', (b: Buffer) => parts.push(b))
    socket.on('error', () => {})
    socket.on('close', () =>
      done(Number(/^HTTP\/1\.1 (\d+)/.exec(Buffer.concat(parts).toString())?.[1]) || null),
    )
    socket.write(text)
    socket.write(body)
  })
}
const current = async () => {
  const { status, body } = await call('GET', '/api/current')
  assert.equal(status, 200)
  return { revision: body.readBigUInt64LE(), project: body.subarray(8), body }
}
const status = () => raw(`GET /health HTTP/1.1\r\nHost: ${host}\r\n\r\n`)
// Port forwarding can deliver connections and closures late.
const recovers = async () => {
  for (let n = 0; (await status()) !== 200; n++) {
    assert(n < 100, 'connections were not released')
    await wait(50)
  }
}
const raster = (width: number, height: number, color: (x: number, y: number) => ArrayLike<number>) => {
  const p = new PNG({ width, height })
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) p.data.set(color(x, y), (y * width + x) * 4)
  return PNG.sync.write(p)
}
const project = async (name: string, bytes: string | Uint8Array, settings: Partial<Settings>) =>
  Buffer.from(
    await (
      await pack({ source: sourceOf(name, bytes), snapshots: [{ ...base, ...settings }], cursor: 0 })
    ).arrayBuffer(),
  )

try {
  const start = await current()
  assert.equal(start.project.length, 0, 'The service already holds a project. Use an isolated volume.')

  // 1. Authorized save and load, then refusals that must change nothing.
  const square = '<svg xmlns="http://www.w3.org/2000/svg" width="20mm" height="10mm"><path d="M0 0h30v15H0z"/></svg>'
  const first = await project('first.svg', square, { width: 20 })
  const saved = await call('POST', '/api/current/' + start.revision, { body: first })
  assert.equal(saved.status, 200)
  assert.equal(saved.body.readBigUInt64LE(), start.revision + 1n)
  const kept = await current()
  assert.equal(Buffer.compare(kept.project, first), 0)
  const save = '/api/current/' + kept.revision
  const wrong = { Authorization: 'Bearer ' + '0'.repeat(64) }
  const large = Buffer.alloc(36 * 1024 * 1024 + 1)
  // Match Rust MAX_BYTES. Size a full V4 layer with the actual encoder so
  // lighting and mix extensions cannot leave the oversized probe in range.
  const fullLayer: Layer = {
    finish: 'gold', strength: 100, invert: false, lighting: defaultLighting('gold'),
    mix: mixable.filter((id) => id !== 'gold').slice(0, maxMix).map(mixPart),
    samples: Array.from({ length: maxSamples }, () => ({
      tool: 'brush', size: 1, subtract: 0, points: Array(maxPoints * 2).fill(1),
    })),
  }
  const layerBytes = studioBytes(fullLayer)
  assert(layerBytes)
  // RGBA and one shared SVG membership byte per pixel.
  const maxRenderBytes = headerBytes + patternSide ** 2 + maxLayers * layerBytes.length + 40_000_000 * 5
  const refusals: Refusal[] = [
    [401, 'GET', '/api/current', { headers: {} }],
    [401, 'GET', '/api/current', { headers: wrong }],
    [401, 'GET', '/api/current?key=' + (container ? 'test-only' : key), { headers: {} }],
    [401, 'POST', save, { headers: {}, body: first }],
    [401, 'POST', save, { headers: wrong, body: first }],
    [401, 'POST', save, { headers: wrong, body: large }],
    [401, 'POST', '/api/render', { headers: wrong, body: large }],
    [403, 'GET', '/api/current', { headers: { ...bearer, Host: 'example.org' } }],
    [403, 'GET', '/', { headers: { Host: 'example.org:3847' } }],
    [403, 'GET', '/health', { headers: { Host: 'example.org' } }],
    [403, 'POST', save, { headers: { ...bearer, Host: 'example.org' } }],
    [403, 'POST', save, { headers: { ...bearer, Origin: 'https://example.org' } }],
    [403, 'POST', save, { headers: { ...bearer, Origin: 'null' } }],
    [403, 'OPTIONS', save, { headers: { Origin: 'https://example.org' } }],
    [409, 'POST', '/api/current/' + start.revision, { body: first }],
    [413, 'POST', save, { body: large }],
    [413, 'POST', '/api/render', { headers: { ...bearer, 'Content-Length': maxRenderBytes + 1 } }],
    [422, 'POST', save, { body: 'not a project, but long enough' }],
    [422, 'POST', save],
    [404, 'DELETE', '/api/current'],
    [404, 'GET', '/api/current/../../etc/passwd'],
  ]
  for (const [status, method, path, options] of refusals) {
    const label = `${status} ${method} ${path.split('?')[0]}`
    const reply = await call(method, path, options)
    assert.equal(reply.status, status, label)
    if (options?.body === large || status === 413) await recovers() // The rest of the upload is still being read.
    assert.equal(reply.body.toString(), String(status), label)
    assert.equal(reply.headers['access-control-allow-origin'], undefined, label)
    assert.equal(Buffer.compare((await current()).body, kept.body), 0, label)
  }
  const lines = `Host: ${host}\r\nAuthorization: Bearer ${key}\r\n`
  const malformed: [label: string, text: string | Uint8Array][] = [
    ['no request line', '\r\n'],
    ['HTTP/1.0', `POST ${save} HTTP/1.0\r\n${lines}Content-Length: ${first.length}\r\n\r\n`],
    ['bare line feeds', `POST ${save} HTTP/1.1\n${lines.replaceAll('\r', '')}\n`],
    ['two lengths', `POST ${save} HTTP/1.1\r\n${lines}Content-Length: 1\r\nContent-Length: ${first.length}\r\n\r\n`],
    ['signed length', `POST ${save} HTTP/1.1\r\n${lines}Content-Length: +${first.length}\r\n\r\n`],
    ['spaced name', `POST ${save} HTTP/1.1\r\n${lines}Content-Length : ${first.length}\r\n\r\n`],
    ['chunked', `POST ${save} HTTP/1.1\r\n${lines}Transfer-Encoding: chunked\r\n\r\n`],
    ['long header', `POST ${save} HTTP/1.1\r\n${lines}X: ${'a'.repeat(9000)}\r\n\r\n`],
    ['not UTF-8', Buffer.concat([Buffer.from(`POST ${save} HTTP/1.1\r\n${lines}X: `), Buffer.from([0xff, 13, 10, 13, 10])])],
  ]
  for (const [label, text] of malformed) {
    // A malformed sender may lose the reply, because its body is not read.
    assert([400, null].includes(await raw(text, first)), label)
    assert.equal(Buffer.compare((await current()).body, kept.body), 0, label)
  }
  pass('authorized save and load · 30 refused requests left the saved project unchanged')

  // 2. Interrupted uploads, and connections that send nothing, release their slots.
  for (const path of [save, '/api/render', save, '/api/render', save, '/api/render']) {
    const socket = net.connect(port, '127.0.0.1')
    socket.on('error', () => {})
    socket.write(`POST ${path} HTTP/1.1\r\n${lines}Content-Length: ${first.length}\r\n\r\n`)
    await new Promise((done) => socket.write(first.subarray(0, -1), done))
    socket.destroy()
  }
  await recovers()
  assert.equal(Buffer.compare((await current()).body, kept.body), 0)
  // One more each time, in case an earlier one was itself refused.
  const idle = []
  try {
    do {
      assert(idle.length < 20, 'no connection limit')
      idle.push(net.connect(port, '127.0.0.1').on('error', () => {}))
      await wait(50)
    } while ((await status()) !== 503 || idle.length < 4)
  } finally {
    idle.forEach((socket) => socket.destroy())
  }
  await recovers()
  assert.equal(Buffer.compare((await current()).body, kept.body), 0)
  // A client that has its answer but has not hung up must not occupy a slot.
  const answered = []
  for (let n = 0; n < 8; n++) {
    const socket = net.connect({ port, host: '127.0.0.1', allowHalfOpen: true }).on('error', () => {})
    answered.push(socket)
    socket.write(`GET /health HTTP/1.1\r\nHost: ${host}\r\n\r\n`)
    let reply = ''
    socket.on('data', (part) => (reply += part))
    await new Promise((done, fail) => {
      socket.setTimeout(5000, () => socket.destroy(Error('Health check timed out')))
      socket.once('error', fail)
      socket.once('end', done)
      socket.once('close', () => fail(Error('Health check closed early')))
    })
    socket.setTimeout(0)
    assert.match(reply, /^HTTP\/1\.1 200/, 'request ' + (n + 1))
  }
  answered.forEach((socket) => socket.destroy())
  pass('interrupted saves change nothing · a fifth connection gets 503 and the service recovers')

  // 3. The native command against the same command in WASM, reply header included.
  const engine = await loadEngine()
  const native = async (head: Uint32Array, rgba: Uint8Array = Buffer.alloc(0)) =>
    call('POST', '/api/render', { body: Buffer.concat([Buffer.from(head.buffer), rgba]) })
  const w = 160,
    h = 120,
    art = new Uint8ClampedArray(w * h * 4)
  // Every alpha, black, white, saturated and mixed color, in no symmetric arrangement.
  for (let i = 0; i < w * h; i++)
    art.set([(i * 7) % 256, (i >> 3) % 256, i % 5 ? (i * 13) % 256 : 0, i % 3 ? (i * 31) % 256 : 255], i * 4)
  for (let i = 0; i < w * 20; i++) art.set(i % w < 80 ? [0, 0, 0, 255] : [255, 255, 255, 255 - (i % 80)], i * 4)
  const source = sourceOf('fixture.png', '', w, h),
    width = (w * 25.4) / 300
  let commands = 0
  const variant: (Partial<Settings> & { pixels: number; most: number })[] = []
  // A ring with soft edges.
  const pattern = patternText(
    Uint8Array.from({ length: 4096 }, (_, i) =>
      Math.min(255, Math.abs(Math.hypot((i % 64) - 30, (i >> 6) - 34) - 18) * 30),
    ),
  )
  const compare = async (settings: Partial<Settings>) => {
    const custom = settings.shape === 'custom',
      tile = studioBytes(settings.studio, custom ? patternBytes(pattern) : undefined) ?? new Uint8Array(0),
      head = header({ ...base, width, ...settings, ...(custom && { pattern: '00000000' }) }, source, w, h),
      reply = await native(head, Buffer.concat([tile, Buffer.from(art)])),
      out = art.slice()
    rust(engine, head, out, tile)
    assert.equal(reply.status, 200)
    const expected = Buffer.concat([Buffer.from(head.buffer), tile, Buffer.from(out)])
    assert.equal(reply.body.length, expected.length)
    let ink = 0
    for (let i = headerBytes + tile.length + 3; i < expected.length; i += 4) ink += reply.body[i]
    assert.equal(reply.body.readUInt32LE(64), Math.floor((ink * 1e6) / (255 * w * h)), 'coverage')
    commands++
    if (Buffer.compare(reply.body, expected)) {
      let pixels = 0,
        most = 0
      for (let i = headerBytes + tile.length; i < expected.length; i += 4) {
        const d = Math.max(...[0, 1, 2, 3].map((c) => Math.abs(reply.body[i + c] - expected[i + c])))
        pixels += +(d > 0)
        most = Math.max(most, d)
      }
      variant.push({ ...settings, pixels, most })
    }
  }
  for (let angle = 0; angle <= 180; angle++)
    for (const lpi of [35, 60, 100])
      for (const smooth of [true, false]) await compare({ screen: true, reduction: 24, angle, lpi, smooth })
  for (const shape of shapes.slice(1))
    for (const angle of [0, 22, 45, 90, 137])
      for (const lpi of [35, 60, 100])
        for (const smooth of [true, false])
          await compare({ screen: true, reduction: 24, shape, angle, lpi, smooth })
  const tones = { shadows: 70, highlights: 5 },
    wear = { wear: 60, wearSize: 1.5, seed: 77 }
  for (const shape of ['circle', 'lines', 'stochastic', 'custom'] as const)
    for (const ppi of [300, 221])
      for (const more of [tones, wear, { dot: 0.4 }, { edge: 35, clean: true }, { fine: true, detail: 40, detailWidth: 0.6 }, { ...tones, ...wear, clean: true, edge: 5, fine: true, glow: true, black: true }]) // prettier-ignore
        for (const smooth of [true, false])
          await compare({ screen: true, reduction: 24, width: (w * 25.4) / ppi, ppi, shape, smooth, ...more })
  for (const finish of ['gold', 'chrome', 'vintage', 'remove', 'protect', 'wear', ...materials] as const) {
    await compare({ studio: { samples: [[0, 0, 1, 1, 0]], invert: false, strength: 83, finish } })
    if (hasFinish(finish))
      await compare({
        studio: {
          samples: [[0xffffff, 5, 0, 0, 0]],
          invert: true,
          strength: 87,
          finish,
          lighting: { ...defaultLighting(finish), angle: 302 },
        },
        screen: true,
        shape: 'custom',
        black: true,
      })
    await compare({
      studio: { samples: [[0xffffff, 5, 0, 0, 0]], invert: true, strength: 100, finish },
      screen: true,
      shape: 'custom',
      black: true,
    })
  }
  for (let bits = 0; bits < 128; bits++)
    for (const tolerance of [0, 18]) {
      const [black, white, custom, screen, fine, glow, smooth] = [1, 2, 4, 8, 16, 32, 64].map((b) => !!(bits & b))
      await compare({ black, white, custom, screen, fine, glow, smooth, tolerance, reduction: 40, color: '#f00010' })
    }
  console.log(JSON.stringify({ commands, variant: variant.length, examples: variant.slice(0, 10) }))
  assert.equal(variant.length, 0, 'native and WASM differ. Record the fixture before accepting it.')
  pass(`${commands} render commands match WASM on every byte, every angle from 0 to 180 degrees included`)

  const invalid: [label: string, edit: (d: Uint32Array) => void, cut?: number][] = [
    ['version', (d) => (d[0] = 1)],
    ['angle', (d) => (d[5] = 181)],
    ['flags', (d) => (d[6] = 256)],
    ['tolerance', (d) => (d[7] = 101)],
    ['color', (d) => (d[8] = 0x1000000)],
    ['reduction', (d) => (d[9] = 101)],
    ['shape', (d) => (d[19] = shapes.length)],
    ['tone', (d) => (d[21] = 101)],
    ['stroke width', (d) => (d[23] = 49)],
    ['dot', (d) => (d[25] = 2001)],
    ['wear patch', (d) => (d[27] = 0)],
    ['seed', (d) => (d[28] = 10000)],
    ['resolution', (d) => (d[3] = 71)],
    ['samples per cell', (d) => ((d[4] = 101), (d[6] |= 8))],
    ['output size', (d) => (d[1] = 2 ** 32 - 1)],
    ['no size', (d) => (d[1] = 0)],
    ['raster size', (d) => (d[10] = 2 ** 31)],
    ['raster above output', (d) => ((d[1] = 1000), (d[2] = 1000))],
    ['missing pixel', () => {}, 4],
    ['missing byte', () => {}, 1],
  ]
  for (const [label, edit, cut = 0] of invalid) {
    const head = header({ ...base, width }, source, w, h)
    edit(head)
    assert.equal((await native(head, Buffer.from(art).subarray(0, art.length - cut))).status, 422, label)
    assert.throws(() => rust(engine, head.slice(), art.slice(0, art.length - cut)), label)
  }
  assert.equal((await call('POST', '/api/render', { body: 'short' })).status, 422)
  assert.equal(Buffer.compare((await current()).body, kept.body), 0)
  pass('21 malformed render commands are refused, 20 of them also in WASM')

  // 4. The editor served by the service, next to the same bundle opened from disk.
  browser = await chromium.launch({
    executablePath: process.env.CHROMIUM_PATH,
    // Keeps the published name and port in Host and Origin. The fixed port stays free.
    args: [`--host-resolver-rules=MAP localhost:3847 127.0.0.1:${port}`],
  })
  const problems: string[] = []
  const chromium_ = browser
  const tab = async (url: string, { fails = false } = {}) => {
    const context = await chromium_.newContext({ viewport: { width: 1440, height: 900 }, acceptDownloads: true })
    context.setDefaultTimeout(30000)
    const page = await context.newPage()
    const log: { renders: number[]; downloads: number } = { renders: [], downloads: 0 }
    page.on('pageerror', (e) => problems.push(e.message))
    page.on('console', (m) => {
      written.push(m.text())
      if (m.type() === 'error' && !fails) problems.push(m.text())
    })
    page.on('request', (r) => {
      written.push(r.url())
      if (!/^(file|blob|data):|^http:\/\/localhost:3847\//.test(r.url())) problems.push(r.url())
    })
    page.on('response', (r) => r.url().endsWith('/api/render') && log.renders.push(r.status()))
    page.on('download', () => log.downloads++)
    page.on('dialog', (d) => d.accept())
    // Playwright includes the navigation URL in errors, including the private fragment.
    await page.goto(url).catch(() => { throw Error('Could not open the editor') })
    const button = (name: string) => page.getByRole('button', { name, exact: true })
    const ready = async () => {
      await page.waitForTimeout(30)
      await page.waitForFunction(
        () => !document.querySelector('footer .spin') && document.querySelector('header .primary:enabled'),
      )
    }
    const name = () => page.locator('.filename strong').textContent()
    const value = (label: string) => page.getByLabel(label, { exact: true }).inputValue()
    const toast = (text: string) => page.locator('.toast', { hasText: text }).waitFor()
    const choose = (file: string, buffer: string | Uint8Array) =>
      page
        .locator('input[accept=".mdtf,.svg,.png"]')
        .setInputFiles({ name: file, mimeType: 'application/octet-stream', buffer: Buffer.from(buffer) })
    const open = async (title: string, buffer: Uint8Array) => {
      await choose('project.mdtf', buffer)
      await page.waitForFunction(
        (t) =>
          !!document.querySelector('dialog[open]') ||
          document.querySelector('.filename strong')?.textContent === t,
        title,
      )
      if (await page.locator('dialog[open]').isVisible()) await button('Replace').click()
      await page.waitForFunction(
        (t) => document.querySelector('.filename strong')?.textContent === t,
        title,
      )
      await ready()
    }
    const set = async (label: string, v: string | number) => {
      await page.getByLabel(label, { exact: true }).fill(String(v))
      await page.getByLabel(label, { exact: true }).press('Enter')
      await ready()
    }
    const request = async () => {
      await button('Export PNG').click()
      await button('Download PNG').click()
    }
    const output = async () => {
      const next = page.waitForEvent('download')
      await request()
      const bytes = readFileSync(await (await next).path())
      await page.locator('dialog[open]').waitFor({ state: 'hidden' })
      written.push(bytes)
      return bytes
    }
    const stored = () => page.locator('.local', { hasText: 'Saved locally' }).waitFor()
    await ready()
    return { page, log, button, ready, name, value, toast, choose, open, set, request, output, stored }
  }
  const link = 'http://localhost:3847/'
  const hosted = await tab(link + '#key=' + key)
  assert(hosted.page.url() === link, 'Launch address was not cleared')
  assert.equal(await hosted.page.evaluate(() => history.length), 2)
  assert(!(await hosted.page.content()).includes(key))
  assert.equal(await hosted.name(), 'first.svg')
  assert.equal(await hosted.value('Width'), '20')
  await hosted.set('Width', 21.5)
  await hosted.stored()
  const edited = await current()
  assert.equal(edited.revision, kept.revision + 1n)
  const n = edited.project.readUInt32BE(6)
  assert.deepEqual(
    (JSON.parse(edited.project.subarray(10, 10 + n).toString()) as { snapshots: Settings[] }).snapshots.map(
      (s) => s.width,
    ),
    [20, 21.5],
  )
  assert.equal(edited.project.subarray(10 + n, -32).toString(), square)
  await hosted.page.reload()
  await hosted.ready()
  assert(hosted.page.url() === link, 'Unexpected address after reload')
  assert.deepEqual([await hosted.name(), await hosted.value('Width')], ['first.svg', '21.5'])
  assert.deepEqual([await hosted.output().then((b) => PNG.sync.read(b).width), hosted.log.renders], [254, [200]])
  pass('launch link restores, saves, reloads and renders · the key leaves the address bar')

  const offline = await tab(pathToFileURL(resolve('dist/index.html')).href)
  const artwork =
    '<svg xmlns="http://www.w3.org/2000/svg" width="40mm" height="20mm" viewBox="0 0 40 20"><defs><linearGradient id="g"><stop stop-color="#06c"/><stop offset="1" stop-color="#fc0" stop-opacity="0"/></linearGradient></defs><path fill="#f00" d="M0 0h6v4H0z"/><path fill="#0f0" d="M34 0h6v4h-6z"/><path fill="#00f" d="M0 16h6v4H0z"/><path fill="url(#g)" d="M2 6h36v5H2z"/><circle cx="14" cy="15" r="3.3"/><circle cx="22" cy="15" r="3.3" fill="#fff"/><path d="M8 1.5h24M8 3l24 1" stroke="#d05" stroke-width=".12"/><circle cx="30" cy="15" r="3.3" fill="#909" opacity=".4"/></svg>'
  const density = [0, 0, 0x2e, 0x23, 0, 0, 0x2e, 0x23, 1] // 11,811 px/m
  const picture = insertChunk(
    raster(472, 236, (x, y) => {
      if (y < 47 && x < 71) return [255, 0, 0, 255]
      if (y < 47 && x > 400) return [0, 255, 0, 255]
      if (y > 188 && x < 71) return [0, 0, 255, 255]
      if (y > 188 && x > 400) return [0, 0, 0, 0]
      if (y > 60 && y < 110) return [x % 256, 90, 200, (x * 255) / 471]
      if (y > 120 && y < 160) return x < 236 ? [0, 0, 0, 255] : [255, 255, 255, 255]
      return (x - y) % 40 < 2 ? [208, 0, 85, 255] : [0, 0, 0, 0]
    }),
    'pHYs',
    density,
  )
  // Orientation 6. The stored rows are columns of the upright picture.
  const upright = PNG.sync.read(picture)
  const turned = insertChunk(
    insertChunk(
      raster(236, 472, (x, y) => upright.data.subarray((x * 472 + 471 - y) * 4, (x * 472 + 471 - y) * 4 + 4)),
      'pHYs',
      density,
    ),
    'eXIf',
    [0x4d, 0x4d, 0, 42, 0, 0, 0, 8, 0, 1, 1, 0x12, 0, 3, 0, 0, 0, 1, 0, 6, 0, 0, 0, 0, 0, 0],
  )
  const plain = { width: 40 },
    screened = { width: 40, black: true, tolerance: 18, screen: true, reduction: 24, fine: true },
    hard = { width: 40, white: true, custom: true, color: '#ff0000', tolerance: 5, screen: true, smooth: false, angle: 45, lpi: 60, reduction: 50, glow: true }, // prettier-ignore
    axis = { width: 40, screen: true, angle: 0, lpi: 100, reduction: 30 }
  const report = []
  for (const [type, bytes] of [['svg', artwork], ['png', picture], ['turned.png', turned]]) // prettier-ignore
    for (const [label, settings] of Object.entries({
      plain,
      screened,
      hard,
      axis,
      resized: { ...screened, width: 63.5, ppi: 240 },
    })) {
      const title = `${label}.${type}`,
        file = await project(title, bytes, settings)
      await hosted.open(title, file)
      await offline.open(title, file)
      const before = hosted.log.renders.length
      const files: [Buffer, Buffer] = [await hosted.output(), await offline.output()]
      assert.deepEqual(hosted.log.renders.slice(before), [200], title)
      const { width, ppi = 300 } = settings as Partial<Settings>
      const side = (mm: number) => Math.round((mm * ppi) / 25.4),
        ppm = Math.round(ppi / 0.0254)
      const [a, b] = files.map((data: Buffer) => {
        const image = PNG.sync.read(data, { checkCRC: true })
        assert(width !== undefined, title + ' needs a width')
        assert.deepEqual([image.width, image.height], [side(width), side(width / 2)], title)
        const at = data.indexOf('pHYs')
        assert.deepEqual([data.readUInt32BE(at + 4), data.readUInt32BE(at + 8), data[at + 12]], [ppm, ppm, 1], title)
        const corner = (x: number, y: number) => {
          const i = (Math.floor(y * (image.height - 1)) * image.width + Math.floor(x * (image.width - 1))) * 4
          return [...image.data.subarray(i, i + 3)]
        }
        // Color is kept under screening, so it shows a mirrored or rotated file in every case.
        const corners: [x: number, y: number, color: number[]][] = [[0.02, 0.04, [255, 0, 0]], [0.98, 0.04, [0, 255, 0]], [0.02, 0.96, [0, 0, 255]]] // prettier-ignore
        for (const [x, y, color] of corners)
          assert(corner(x, y).every((v, c) => Math.abs(v - color[c]) < 3), `${title} ${corner(x, y)}`)
        let ink = 0
        for (let i = 3; i < image.data.length; i += 4) ink += image.data[i]
        return { ...image, ink: (ink * 100) / (image.data.length / 4) / 255 }
      })
      let pixels = 0,
        alpha = 0,
        most = 0
      assert(a && b, title)
      for (let i = 0; i < a.data.length; i += 4) {
        const d = Math.max(...[0, 1, 2, 3].map((c) => Math.abs(a.data[i + c] - b.data[i + c])))
        pixels += +(d > 0)
        alpha += +(a.data[i + 3] !== b.data[i + 3])
        most = Math.max(most, d)
      }
      assert(a.ink > 5 && a.ink < 95, title)
      report.push({ title, size: `${a.width}x${a.height}`, ppm, native: a.ink.toFixed(3), wasm: b.ink.toFixed(3), pixels, alpha, most, 'same file': !Buffer.compare(files[0], files[1]) }) // prettier-ignore
    }
  console.table(report)
  assert.equal(offline.log.renders.length, 0)
  assert(report.every((r) => !r.pixels && r['same file']), 'Exports differ. Record the fixture before accepting it.')
  pass(`${report.length} SVG and PNG exports match in pixels, alpha, size, density, orientation and coverage`)

  // 5. Cancellation, and an export that leaves nothing to print.
  const big = '<svg xmlns="http://www.w3.org/2000/svg" width="400mm" height="400mm" viewBox="0 0 4 4"><path fill="#06c" d="M0 0h3v4H0z"/></svg>' // prettier-ignore
  await hosted.open('big.svg', await project('big.svg', big, { width: 400, screen: true, reduction: 50 }))
  await hosted.stored()
  const held = await current(),
    count = hosted.log.downloads,
    done = hosted.log.renders.length
  for (let i = 0; i < 6; i++) {
    const sent = hosted.page.waitForEvent('request', (r) => r.url().endsWith('/api/render'))
    await hosted.request()
    await sent
    await hosted.button('Cancel').click()
    await hosted.page.locator('dialog[open]').waitFor({ state: 'hidden' })
  }
  await recovers()
  await hosted.set('Width', 101.6)
  assert.equal(PNG.sync.read(await hosted.output()).width, 1200)
  await wait(1500) // Longer than a late answer would need.
  assert.equal(hosted.log.downloads, count + 1)
  assert.deepEqual(hosted.log.renders.slice(done), [200])
  await hosted.stored()
  assert.equal((await current()).revision, held.revision + 1n)
  pass('6 exports cancelled during the native request give no file · the next one uses the new width')

  const blank = await project('blank.svg', '<svg xmlns="http://www.w3.org/2000/svg" width="200mm" height="100mm"><rect width="50%" height="100%" fill="#fff"/></svg>', { width: 200, white: true }) // prettier-ignore
  for (const t of [hosted, offline]) {
    await t.open('blank.svg', blank)
    const before = t.log.downloads
    await t.request()
    await t.toast('No artwork remains.')
    assert.equal(t.log.downloads, before)
    await t.button('White').click()
    await t.ready()
    assert.equal(PNG.sync.read(await t.output()).width, 2362)
  }
  pass('an empty result is refused in both modes and exports once corrected')

  // 6. Invalid artwork, a stale tab and a wrong key leave the saved project alone.
  await hosted.stored()
  const last = await current()
  const broken = Buffer.from(picture)
  broken[broken.indexOf('IDAT') + 20] ^= 255
  const damaged = Buffer.from(blank)
  damaged[damaged.length - 40] ^= 1
  const rejected: [file: string, data: string | Uint8Array, text: string][] = [
    ['script.svg', '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1 1"><script/></svg>', 'External references'],
    ['cut.svg', artwork.slice(0, 300), 'Invalid SVG.'],
    ['broken.png', broken, 'Unable to read this PNG.'],
    ['damaged.mdtf', damaged, 'Project checksum failed.'],
  ]
  for (const [file, data, text] of rejected) {
    await hosted.choose(file, data)
    await hosted.toast(text)
    await hosted.button('Dismiss').click()
    assert.equal(await hosted.name(), 'blank.svg')
  }
  await wait(800) // Longer than the autosave delay.
  assert.equal(Buffer.compare((await current()).body, last.body), 0)

  const second = await tab(link + '#key=' + key, { fails: true })
  await hosted.set('Width', 150)
  await hosted.stored()
  const newest = await current()
  await second.set('Width', 90)
  await second.toast('Another tab saved changes.')
  assert.equal(Buffer.compare((await current()).body, newest.body), 0)

  const stranger = await tab(link + '#key=' + '0'.repeat(64), { fails: true })
  await stranger.toast('Reopen the private link')
  assert.equal(await stranger.name(), 'Summit Trail Club.svg')
  await stranger.set('Width', 254)
  for (let i = 0; i < 3; i++) {
    await stranger.request()
    await stranger.page.locator('dialog[open]').waitFor({ state: 'hidden' })
    assert.equal(stranger.log.renders.length, i + 1)
    await stranger.toast('Reopen the private link')
    assert.equal(await stranger.page.locator('.toast', { hasText: 'Could not render' }).count(), 0)
  }
  assert.deepEqual([stranger.log.renders, stranger.log.downloads], [[401, 401, 401], 0])
  await wait(800)
  assert.equal(Buffer.compare((await current()).body, newest.body), 0)
  pass('invalid artwork, a stale tab and a wrong key leave the saved project unchanged')

  // 7. R02 follow-up: the full 450 x 500 mm press, with transparency and knockout cleanup at
  // 35 LPI, saved, reopened, exported, decoded independently, then cancelled and retried.
  // The semi-transparent rect sits over bare (transparent) viewBox, not over the black fill:
  // compositing over opaque black would always yield alpha 255, hiding the partial alpha this
  // test needs through clean_edges()'s non-knockout branch.
  const pressArt =
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 9 10">' +
    '<rect width="9" height="4" fill="#000"/>' +
    '<rect y="6" width="9" height="4" fill="#000"/>' +
    '<rect width="1" height="1" fill="#f00"/>' +
    '<rect x="8" width="1" height="1" fill="#0f0"/>' +
    '<rect y="9" width="1" height="1" fill="#00f"/>' +
    '<rect x="3" y="4" width="3" height="2" fill="#f0a" fill-opacity=".5"/>' +
    '</svg>'
  const pressSettings = { width: 450, black: true, clean: true, tolerance: 18, screen: true, lpi: 35, reduction: 24 }
  const press = await project('press.svg', pressArt, pressSettings)
  await hosted.open('press.svg', press)
  await hosted.stored()
  const checkPress = (bytes: Buffer) => {
    const image = PNG.sync.read(bytes, { checkCRC: true })
    assert.deepEqual([image.width, image.height], [5315, 5906], 'full press size')
    const at = bytes.indexOf('pHYs')
    assert.deepEqual([bytes.readUInt32BE(at + 4), bytes.readUInt32BE(at + 8), bytes[at + 12]], [11811, 11811, 1], 'density')
    const corner = (x: number, y: number) => {
      const i = (Math.round(y * (image.height - 1)) * image.width + Math.round(x * (image.width - 1))) * 4
      return [...image.data.subarray(i, i + 4)]
    }
    const corners: [x: number, y: number, color: number[]][] = [[0.02, 0.02, [255, 0, 0, 255]], [0.98, 0.02, [0, 255, 0, 255]], [0.02, 0.98, [0, 0, 255, 255]]] // prettier-ignore
    for (const [x, y, color] of corners)
      assert(corner(x, y).every((v, c) => Math.abs(v - color[c]) < 3), `press corner ${x},${y}: ${corner(x, y)}`)
    assert.equal(corner(0.5, 0.05)[3], 0, 'knocked-out background is transparent')
    // Halftone screening turns the semi-transparent rect's interior into dots of full and zero
    // coverage, so partial alpha only survives at a dot's anti-aliased rim: scan the rect's area
    // for one, rather than sampling a single point that may land inside or outside a dot.
    let partial = false
    for (let fx = 0.34; fx <= 0.66 && !partial; fx += 0.01)
      for (let fy = 0.41; fy <= 0.59 && !partial; fy += 0.01) partial ||= corner(fx, fy)[3] > 0 && corner(fx, fy)[3] < 255
    assert(partial, 'no partial-alpha pixel found in the transparent rect')
  }
  // A full-press export is much slower than the small fixtures above — rasterizing the SVG client
  // side and moving a 125 MB request/response both scale with the pixel count — so it needs more
  // room than the default timeout.
  const pressOutput = async () => {
    const next = hosted.page.waitForEvent('download', { timeout: 180_000 })
    await hosted.request()
    const bytes = readFileSync(await (await next).path())
    await hosted.page.locator('dialog[open]').waitFor({ state: 'hidden', timeout: 180_000 })
    return bytes
  }
  await hosted.page.reload()
  await hosted.ready()
  assert.deepEqual([await hosted.name(), await hosted.value('Width')], ['press.svg', '450'])
  checkPress(await pressOutput())
  pass('full 450 x 500 mm press with transparency and 35 LPI cleanup saves, reopens and exports at the exact size and density')

  const pressSent = hosted.page.waitForEvent('request', (r) => r.url().endsWith('/api/render'))
  await hosted.request()
  await pressSent
  await hosted.button('Cancel').click()
  await hosted.page.locator('dialog[open]').waitFor({ state: 'hidden' })
  await recovers()
  await hosted.ready()
  checkPress(await pressOutput())
  pass('a cancelled full press export leaves the next, retried export unaffected')

  // 8. The key appears nowhere the service or the browser wrote.
  written.push(newest.project, ...report.map((r) => JSON.stringify(r)))
  assert(!written.some((entry) => Buffer.from(entry).includes(key)))
  assert.equal(problems.length, 0, 'Unexpected browser error or request')
  pass(`key absent from ${container ? '' : 'service output, '}request addresses, console, project and PNG files · Chromium ${browser.version()}`)
} finally {
  await browser?.close()
  server?.stdin.end()
  rmSync(dir, { recursive: true, force: true })
}
