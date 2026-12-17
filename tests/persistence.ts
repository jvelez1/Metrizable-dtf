// Issue #6: autosave, conflicts and recovery in a real Chromium against the real Rust service.
// Run after `npm run build`. Needs cargo. Set CHROMIUM_PATH to use an installed browser.
//
// Default: builds engine/src/main.rs with the data path, key path and port redirected to a temporary folder.
// The HTTP, revision and file code is unchanged, but there is no container.
// PODMAN_IMAGE=localhost/romy-dtf:0.1.0: runs the same steps in disposable containers with their own name,
// volume, secret and port 8080. It never touches the romy-dtf container, its volume or its key.
import { chromium } from 'playwright'
import { execFileSync, spawn } from 'node:child_process'
import { createHash, randomBytes } from 'node:crypto'
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { connect, createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { insertChunk } from './png-fixture.mjs'
import { PNG } from 'pngjs'
import assert from 'node:assert/strict'
import type { ChildProcess } from 'node:child_process'
import type { AddressInfo } from 'node:net'
import type { Settings } from '../src/model'

// The project metadata this test reads back out of a saved .mdtf file.
type Meta = { name: string; snapshots: Settings[]; cursor: number }

const image = process.env.PODMAN_IMAGE
const pass = (text: string) => console.log('PASS', text)
const sleep = (ms: number) => new Promise((done) => setTimeout(done, ms))
const work = mkdtempSync(join(tmpdir(), 'romy-dtf-persistence-'))
const freePort = () =>
  new Promise<number>((done) => {
    const s = createServer().listen(0, '127.0.0.1', () => {
      const { port } = s.address() as AddressInfo
      s.close(() => done(port))
    })
  })
// The service accepts only its own host names. 8080 is the one that does not clash with the launcher.
const port = image ? 8080 : await freePort()
const origin = 'http://127.0.0.1:' + port
const podman = (args: string[], input?: string) =>
  execFileSync('podman', ['--connection', 'podman-machine-default', ...args], { input, encoding: 'utf8' })
const newKey = () => randomBytes(32).toString('hex')

let binary: string | undefined
if (!image) {
  let source = readFileSync('engine/src/main.rs', 'utf8')
  for (const [from, to] of [
    ['"/data".to_string()', 'std::env::var("TEST_DATA").unwrap()'],
    ['"/run/secrets/romy-dtf"', 'std::env::var("TEST_KEY").unwrap()'],
    ['"0.0.0.0:8080"', '"127.0.0.1:8080"'],
  ]) {
    assert.equal(source.split(from).length, 2, 'main.rs changed. Update the redirection of ' + from)
    source = source.replace(from, to)
  }
  const crate = join(work, 'crate')
  mkdirSync(crate)
  for (const path of ['Cargo.toml', 'Cargo.lock', 'engine/src']) cpSync(path, join(crate, path), { recursive: true })
  writeFileSync(join(crate, 'engine/src/main.rs'), source.replaceAll('8080', String(port)))
  execFileSync('cargo', ['build', '--quiet', '--offline', '--locked', '--release', '--bin', 'romy-dtf'], {
    cwd: crate,
    stdio: 'inherit',
  })
  binary = join(crate, 'target/release/romy-dtf')
}

// One disposable installation: a data folder or volume, a key, and the process or container using them.
// Only removal is needed at the end, so naming that much avoids a circular type.
const installs: { remove: () => Promise<void> }[] = []
function install(label: string) {
  const name = `romy-dtf-test-${randomBytes(8).toString('hex')}-${label}`
  const dir = join(work, label)
  let child: ChildProcess | undefined,
    key = newKey()
  const exited = () => new Promise<void>((done) => child && (child.exitCode ?? child.signalCode) === null ? child.once('exit', () => done()) : done()) // prettier-ignore
  const ready = async () => {
    for (let i = 0; i < 60; i++) {
      if (await fetch(origin + '/health').then((r) => r.ok, () => false)) return
      await sleep(250)
    }
    throw Error(name + ' did not start')
  }
  const create = () => {
    if (!image) return writeFileSync(join(dir, 'key'), key)
    podman(['secret', 'create', '--replace', name, '-'], key)
    // Same restrictions as Start.command.
    podman([
      'create', '--init', '--name', name, '--label', 'io.romy-dtf.test=' + process.pid,
      '--pull=never', '--read-only', '--cap-drop=ALL', '--security-opt=no-new-privileges',
      '--pids-limit=64', '--memory=1g', '--cpus=2',
      '--secret', name + ',target=/run/secrets/romy-dtf,uid=10001,gid=10001,mode=0400',
      '--volume', name + ':/data:U', '--publish', '127.0.0.1:8080:8080', image,
    ]) // prettier-ignore
  }
  const app = {
    get key() {
      return key
    },
    link: () => origin + '/#key=' + key,
    async start() {
      if (image) podman(['start', name])
      else {
        assert(binary, 'the test binary must be built first')
        child = spawn(binary, {
          env: { TEST_DATA: join(dir, 'data'), TEST_KEY: join(dir, 'key') },
          stdio: ['ignore', 'inherit', 'inherit'],
        })
      }
      await ready()
    },
    async stop(signal: NodeJS.Signals = 'SIGTERM') {
      if (image) {
        podman(signal === 'SIGKILL' ? ['kill', name] : ['stop', '--time', '15', name])
        return
      }
      child?.kill(signal)
      await exited()
    },
    // What Start.command --build does: a new container and key, the same volume.
    async replace() {
      await app.stop()
      if (image) podman(['rm', name])
      key = newKey()
      create()
      await app.start()
    },
    api: (path: string, init?: RequestInit, bearer = key) =>
      fetch(origin + path, { ...init, headers: { Authorization: 'Bearer ' + bearer } }),
    async stored() {
      const res = await app.api('/api/current')
      assert.equal(res.status, 200)
      const body = Buffer.from(await res.arrayBuffer())
      return { revision: body.readBigUInt64LE(0), bytes: body.subarray(8) }
    },
    async put(bytes: Uint8Array) {
      const { revision } = await app.stored()
      assert.equal(
        (await app.api('/api/current/' + revision, { method: 'POST', body: new Uint8Array(bytes) })).status,
        200,
      )
    },
    async remove() {
      if (!image) {
        child?.kill('SIGKILL')
        return
      }
      for (const args of [['rm', '--force', '--time', '0', name], ['volume', 'rm', name], ['secret', 'rm', name]])
        try {
          podman(args)
        } catch {}
    },
  }
  installs.push(app)
  if (!image) mkdirSync(join(dir, 'data'), { recursive: true })
  create()
  return app
}

const sha = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest()
// The newest undo step. Every project this test writes has at least one.
const latest = (meta: Meta) => {
  const step = meta.snapshots.at(-1)
  assert(step, 'the project has no undo steps')
  return step
}
// An independent reading of the project container.
const unpack = (file: Buffer): { meta: Meta; source: Buffer } => {
  assert.equal(file.toString('latin1', 0, 6), 'MDTF1\n')
  assert.deepEqual(file.subarray(-32), sha(file.subarray(0, -32)))
  const n = file.readUInt32BE(6)
  return { meta: JSON.parse(file.toString('utf8', 10, 10 + n)) as Meta, source: file.subarray(10 + n, -32) }
}
const raster = (width: number, height: number, color: (x: number, y: number) => ArrayLike<number>) => {
  const p = new PNG({ width, height })
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) p.data.set(color(x, y), (y * width + x) * 4)
  return PNG.sync.write(p)
}
// Two ancillary chunks that any re-encoding would drop.
const photo = insertChunk(
  insertChunk(raster(120, 80, (x, y) => [x * 2, y * 3, 90, (x * y) % 256]), 'pHYs', [0, 0, 0x2e, 0x23, 0, 0, 0x2e, 0x23, 1]), // prettier-ignore
  'tEXt',
  Buffer.from('Comment\0original bytes'),
)

// No name resolves, so anything that is not on this Mac fails.
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_PATH,
  args: ['--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1'],
})
const errors: string[] = [],
  outside: string[] = []
async function session() {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } })
  context.setDefaultTimeout(20000)
  return async (url: string) => {
    const page = await context.newPage()
    const dialogs: string[] = []
    page.on('pageerror', (e) => errors.push(e.message))
    page.on('request', (r) => {
      if (!/^(file|blob|data):/.test(r.url()) && !r.url().startsWith(origin + '/')) outside.push(r.url())
    })
    page.on('dialog', (d) => {
      dialogs.push(d.type())
      d.accept()
    })
    const button = (name: string) => page.getByRole('button', { name, exact: true })
    const field = (label: string) => page.getByLabel(label, { exact: true })
    const status = page.locator('.local')
    const tab = {
      page,
      dialogs,
      button,
      status: async () => (await status.textContent())?.trim(),
      is: (text: string) => status.filter({ hasText: text }).waitFor(),
      toast: (text: string) => page.locator('.toast', { hasText: text }).waitFor(),
      name: () => page.locator('.filename strong').textContent(),
      value: (label: string) => field(label).inputValue(),
      async ready() {
        await page.waitForTimeout(30)
        await page.waitForFunction(
          () => !document.querySelector('footer .spin') && document.querySelector('header .primary:enabled'),
        )
      },
      async go(to: string) {
        await page.goto(to)
        await tab.ready()
      },
      async reload() {
        await page.reload()
        await tab.ready()
      },
      async set(label: string, v: string | number) {
        await field(label).fill(String(v))
        await field(label).press('Enter')
        await tab.ready()
      },
      async press(name: string) {
        await button(name).click()
        await tab.ready()
      },
      // An edited or stored design asks before it is replaced. The untouched sample does not.
      async open(name: string, buffer: Buffer, { replace = true, shows = name } = {}) {
        await page
          .locator('input[accept=".mdtf,.svg,.png"]')
          .setInputFiles({ name, mimeType: 'application/octet-stream', buffer })
        if (replace) await button('Replace').click()
        await page.locator('.filename strong', { hasText: shows }).waitFor()
        await tab.ready()
      },
      async download(action: () => Promise<unknown>) {
        const next = page.waitForEvent('download')
        await action()
        return readFileSync(await (await next).path())
      },
      copy: () => tab.download(() => button('Save project').click()),
      settings: async () => ({
        width: await tab.value('Width'),
        height: await tab.value('Height'),
        ppi: await tab.value('Resolution'),
        black: await button('Black').getAttribute('aria-pressed'),
        tolerance: (await field('Tolerance').count()) ? await tab.value('Tolerance') : undefined,
        lpi: (await field('Frequency').count()) ? await tab.value('Frequency') : undefined,
        angle: (await field('Angle').count()) ? await tab.value('Angle') : undefined,
        undo: await button('Undo').isEnabled(),
        redo: await button('Redo').isEnabled(),
      }),
      pixels: () =>
        page.evaluate(async () => {
          const c = document.querySelectorAll('canvas')[1]
          if (!c) throw Error('no processed canvas')
          const ctx = c.getContext('2d')
          if (!ctx) throw Error('no 2d context')
          const { data } = ctx.getImageData(0, 0, c.width, c.height)
          const hash = await crypto.subtle.digest('SHA-256', data)
          return [c.width, c.height, ...new Uint8Array(hash)].join()
        }),
      // Closes like a person would, so the unsaved-changes prompt can appear.
      async close() {
        const closed = page.waitForEvent('close')
        await page.close({ runBeforeUnload: true })
        await closed
        return dialogs
      },
    }
    await tab.go(url)
    return tab
  }
}
const same = (a: Uint8Array, b: Uint8Array, label: string) =>
  assert.equal(Buffer.compare(a, b), 0, label)
const saved = 'Saved locally',
  unsaved = 'Unsaved changes',
  conflict = 'Another tab saved changes. Download a copy before reloading.',
  failed = 'Could not autosave. Trying again. Download a project copy to be safe.',
  expired = 'Access expired. Download a project copy, then reopen from the Podman launcher.',
  relaunch = 'Reopen the private link from the Podman launcher.'
const only = process.env.ONLY // Comma-separated step names, for diagnosis.
const failures: string[] = []
async function step(name: string, text: string, run: () => Promise<void>) {
  if (only && !only.split(',').includes(name)) return
  try {
    await run()
    pass(text)
  } catch (e) {
    failures.push(name)
    const detail = e instanceof Error ? e.message : String(e)
    console.log('FAIL', `[${name}]`, text, '\n ', detail.split('\n').slice(0, 6).join('\n  '))
  }
}

try {
  const app = install('main')
  await app.start()
  const tabs = await session()
  let a = await tabs(app.link())
  let backup: Buffer = Buffer.alloc(0)

  // Every step starts from this project, saved, in a single open tab.
  const begin = async () => {
    await a.page.close().catch(() => {})
    await app.put(backup)
    a = await tabs(app.link())
    assert.equal(await a.value('Width'), '15')
    assert.equal(await a.status(), saved)
  }
  {
    assert.equal(await a.page.evaluate(() => location.href), origin + '/') // The key left the address bar.
    assert.equal((await app.stored()).bytes.length, 0) // Looking at the sample stores nothing.
    await a.open('diseño ñ.png', photo, { replace: false })
    await a.set('Width', 15)
    await a.press('Black')
    await a.page.getByLabel('Tolerance', { exact: true }).fill('7')
    await a.set('Resolution', 400)
    await a.press('Undo') // Leave one redo step.
    await a.is(saved)
    const before = [await a.settings(), await a.pixels()]
    backup = await a.copy()
    same((await app.stored()).bytes, backup, 'autosave and portable copy')
    const { meta, source } = unpack(backup)
    same(source, photo, 'original artwork')
    assert.equal(latest(meta).ppi, 400)
    assert.equal(meta.cursor, meta.snapshots.length - 2)
    await a.reload()
    assert.deepEqual(a.dialogs, []) // Saved, so nothing to confirm.
    assert.equal(await a.status(), saved)
    assert.equal(await a.name(), 'diseño ñ.png')
    assert.deepEqual([await a.settings(), await a.pixels()], before)
    same((await app.stored()).bytes, backup, 'reloading writes nothing')
    await a.press('Redo')
    assert.equal(await a.value('Resolution'), '400')
    for (let i = 0; i < meta.snapshots.length - 1; i++) await a.press('Undo')
    assert(await a.button('Undo').isDisabled())
    assert.equal(await a.value('Width'), '10.16')
    await a.is(saved)
    assert.deepEqual(unpack((await app.stored()).bytes).meta, { ...meta, cursor: 0 })
    pass('reload restores original bytes, dimensions, settings, pixels, undo and redo')
  }

  await step('quick-close', 'closing before the autosave finishes asks first', async () => {
    await begin()
    await a.page.getByLabel('Width', { exact: true }).fill('16')
    await a.page.getByLabel('Width', { exact: true }).press('Enter')
    assert.deepEqual(await a.close(), ['beforeunload'])
  })

  await step('tabs', 'a stale tab cannot overwrite newer work, keeps its own and can download it', async () => {
    await begin()
    const b = await tabs(app.link())
    await a.set('Width', 21)
    await a.is(saved)
    const winner = (await app.stored()).bytes
    assert.equal(latest(unpack(winner).meta).width, 21)
    await b.set('Width', 22)
    await b.toast(conflict)
    assert.equal(await b.status(), unsaved)
    await b.set('Width', 23)
    await b.open('other.png', raster(20, 20, () => [1, 2, 3, 255])) // Replacing the design does not help either.
    await b.page.waitForTimeout(800) // Longer than the autosave delay.
    same((await app.stored()).bytes, winner, 'the first tab still wins')
    assert.equal(unpack(await b.copy()).meta.name, 'other.png')
    await b.page.reload()
    await b.ready()
    assert.deepEqual(b.dialogs, ['beforeunload'])
    assert.equal(await b.value('Width'), '21')
    await b.close()
  })

  await step('tabs-copy', 'the stale tab recovers its edits from the downloaded copy', async () => {
    await begin()
    const b = await tabs(app.link())
    await a.set('Width', 21)
    await a.is(saved)
    await b.set('Width', 23)
    await b.toast(conflict)
    const copy = await b.copy()
    assert.equal(latest(unpack(copy).meta).width, 23)
    same(unpack(copy).source, photo, 'artwork in the stale copy')
    await b.reload()
    await b.open('copy.mdtf', copy, { shows: 'diseño ñ.png' })
    await b.page.waitForFunction(
      () => document.querySelector<HTMLInputElement>('[aria-label="Width"]')?.value === '23',
    )
    await b.is(saved)
    same((await app.stored()).bytes, copy, 'recovered copy')
    await b.close()
  })

  await step('tabs-race', 'two tabs saving at once leave one winner and one warned tab', async () => {
    await begin()
    const b = await tabs(app.link())
    await Promise.all([a.set('Width', 31), b.set('Width', 32)])
    await sleep(1500)
    const states = [await a.status(), await b.status()]
    assert.deepEqual([...states].sort(), [saved, unsaved])
    const width = latest(unpack((await app.stored()).bytes).meta).width
    assert.equal(width, states[0] === saved ? 31 : 32)
    await b.close()
  })

  await step('busy', 'autosave survives a moment when the service is busy', async () => {
    await begin()
    // The service answers 503 to a fifth connection. Browsers and other tabs can hold idle ones.
    const idle = Array.from({ length: 4 }, () => connect(port, '127.0.0.1').on('error', () => {}))
    await sleep(200)
    await a.set('Width', 41)
    await sleep(700)
    idle.forEach((s) => s.destroy())
    await a.is(saved)
    assert.equal(latest(unpack((await app.stored()).bytes).meta).width, 41)
    await a.set('Width', 42)
    await a.is(saved)
  })

  await step('lost-reply', 'a save whose reply is lost is not mistaken for another tab', async () => {
    await begin()
    let lost = 0
    await a.page.route('**/api/current/**', async (route) => {
      if (lost++) return route.continue()
      await route.fetch()
      await route.abort()
    })
    await a.set('Width', 43)
    await a.is(saved)
    assert(lost > 0)
    await a.set('Width', 44)
    await a.is(saved)
    assert.equal(latest(unpack((await app.stored()).bytes).meta).width, 44)
  })

  await step('stopped', 'with the app stopped, edits stay in the tab, can be downloaded and closing asks', async () => {
    await begin()
    await app.stop()
    await a.set('Width', 45)
    await a.toast(failed)
    assert.equal(await a.status(), unsaved)
    assert.equal(latest(unpack(await a.copy()).meta).width, 45)
    assert.deepEqual(await a.close(), ['beforeunload'])
    await app.start()
    same((await app.stored()).bytes, backup, 'stored project')
  })

  await step('resume', 'autosave resumes by itself after a long stop, without another edit', async () => {
    await begin()
    await app.stop()
    await a.set('Width', 46)
    await a.toast(failed)
    await a.set('Width', 47) // Editing goes on during the outage.
    await sleep(6000)
    assert.equal(await a.status(), unsaved)
    await app.start()
    await a.is(saved)
    assert.equal(await a.page.locator('.toast').count(), 0)
    assert.equal(latest(unpack((await app.stored()).bytes).meta).width, 47)
    await a.set('Width', 48)
    await a.is(saved)
  })

  await step('unread', 'if the project cannot be read on opening, nothing replaces it', async () => {
    await begin()
    await a.page.route('**/api/current', (route) => route.abort())
    await a.page.reload()
    await a.toast('Could not read the saved project. It was not changed. Reload to try again.')
    await a.ready()
    await a.set('Width', 49)
    await a.page.waitForTimeout(800)
    same((await app.stored()).bytes, backup, 'stored project')
    await a.page.unroute('**/api/current')
    await a.reload()
    assert.equal(await a.value('Width'), '15')
  })

  await step('restart', 'restart keeps the project and the key', async () => {
    await begin()
    const before = [await a.settings(), await a.pixels()]
    await app.stop()
    await app.start()
    same((await app.stored()).bytes, backup, 'stored project')
    await a.reload()
    assert.deepEqual([await a.settings(), await a.pixels()], before)
    assert.equal(await a.status(), saved)
  })

  await step('restart-open', 'a tab left open through a restart keeps saving', async () => {
    await begin()
    await app.stop()
    await app.start()
    await a.set('Width', 51)
    await a.is(saved)
    assert.equal(latest(unpack((await app.stored()).bytes).meta).width, 51)
  })

  await step('restart-stale', 'a restart does not let a stale tab overwrite newer work', async () => {
    await begin()
    const b = await tabs(app.link())
    await a.set('Width', 52)
    await a.is(saved)
    await app.stop()
    await app.start()
    await b.set('Width', 53)
    await b.toast(conflict)
    assert.equal(latest(unpack((await app.stored()).bytes).meta).width, 52)
    await b.close()
  })

  await step('kill', 'ten forced stops during large saves always leave a complete project', async () => {
    await begin()
    const { meta } = unpack(backup)
    const large = (i: number) => {
      const json = Buffer.from(JSON.stringify({ ...meta, name: i + '.png' })),
        head = Buffer.from('MDTF1\n\0\0\0\0')
      head.writeUInt32BE(json.length, 6)
      const body = Buffer.concat([head, json, randomBytes(24_000_000)])
      return Buffer.concat([body, sha(body)])
    }
    let current = backup,
      kept = 0
    for (let i = 0; i < 10; i++) {
      const next = large(i)
      const { revision } = await app.stored()
      const request = app.api('/api/current/' + revision, { method: 'POST', body: next }).catch(() => {})
      await sleep(i * 6)
      await app.stop('SIGKILL')
      await request
      await app.start()
      const { bytes } = await app.stored()
      unpack(bytes)
      if (bytes.equals(current)) kept++
      else same(bytes, next, 'old or new, never a mix')
      current = bytes
    }
    console.log(`     ${kept} kept the previous save, ${10 - kept} had finished the new one`)
  })

  await step('replace', 'replacement keeps the project, refuses the old key and accepts the new link', async () => {
    await begin()
    const before = [await a.settings(), await a.pixels()]
    const old = app.key
    await app.replace()
    assert.notEqual(app.key, old)
    const stale: [path: string, init?: RequestInit][] = [
      ['/api/current'],
      ['/api/current/0', { method: 'POST', body: new Uint8Array(backup) }],
      ['/api/render', { method: 'POST' }],
    ]
    for (const [path, init] of stale)
      // The service answers before reading a refused body, so the client can see a reset instead of the 401.
      assert.equal(await app.api(path, init, old).then((r: Response) => r.status, () => init && 401), 401)
    same((await app.stored()).bytes, backup, 'refused requests change nothing')
    await a.set('Width', 61) // The old tab cannot save, says so and keeps the edit.
    await a.toast(expired)
    assert.equal(latest(unpack(await a.copy()).meta).width, 61)
    const b = await tabs(app.link())
    assert.deepEqual([await b.settings(), await b.pixels()], before)
    assert.equal(await b.status(), saved)
    await b.set('Width', 62)
    await b.is(saved)
    const newest = (await app.stored()).bytes
    await a.page.reload() // Without access it shows the sample and must never store it.
    await a.ready()
    await a.toast(relaunch)
    await a.set('Width', 63)
    await a.page.waitForTimeout(800)
    same((await app.stored()).bytes, newest, 'project after the old tab reloads')
    await b.close()
  })

  await step('same-tab', 'the new link also works when pasted into the old tab', async () => {
    await begin()
    await app.replace()
    await a.set('Width', 65)
    await a.toast(expired)
    await a.page.goto(app.link())
    await a.is(saved) // The stored project is back.
    assert.equal(await a.page.evaluate(() => location.href), origin + '/')
    assert.deepEqual(a.dialogs, ['beforeunload']) // The unsaved edit asked first.
    await a.ready()
    assert.equal(await a.value('Width'), '15')
    await a.set('Width', 64)
    await a.is(saved)
    assert.equal(latest(unpack((await app.stored()).bytes).meta).width, 64)
  })

  await step('update', 'a project autosaved by the first release opens and saves without loss', async () => {
    const old = readFileSync('tests/fixtures/v1-e982020.mdtf')
    const { meta, source } = unpack(old)
    await begin()
    await app.put(old)
    await app.replace()
    const b = await tabs(app.link())
    same((await app.stored()).bytes, old, 'opening does not rewrite the project')
    assert.equal(await b.name(), 'Recuperación v1.svg')
    const now = await b.settings()
    assert.deepEqual(
      [now.width, now.height, now.black, now.lpi, now.angle, now.undo, now.redo],
      ['90.5', '60.333', 'true', '35', '45', true, true],
    )
    same(await b.copy(), old, 'copy of the older project')
    await b.press('Redo')
    assert.equal(await b.value('Frequency'), '40')
    await b.is(saved)
    const after = unpack((await app.stored()).bytes)
    same(after.source, source, 'artwork after an update')
    assert.deepEqual(after.meta, { ...meta, cursor: 6 })
    await b.close()
  })

  await step('damaged', 'a damaged stored project is kept, downloads intact and only then can be replaced', async () => {
    await begin()
    const bad = Buffer.from(backup)
    bad[bad.length - 40] ^= 1
    await app.put(bad)
    await a.reload()
    await a.toast('The saved project could not be opened. It was not changed.')
    await a.set('Width', 71)
    await a.page.waitForTimeout(800)
    same((await app.stored()).bytes, bad, 'damaged bytes are kept for recovery')
    await a.button('Recover').click()
    assert(await a.button('Start again').isDisabled()) // Not before the file is downloaded.
    mkdirSync('test-results', { recursive: true })
    await a.page.screenshot({ path: 'test-results/issue-6-recover.png' })
    same(await a.download(() => a.button('Download file').click()), bad, 'downloaded damaged file')
    await a.button('Cancel').click()
    same((await app.stored()).bytes, bad, 'downloading changes nothing')
    await a.button('Recover').click()
    await a.button('Start again').click()
    await a.is(saved)
    assert.equal(latest(unpack((await app.stored()).bytes).meta).width, 71)
    await a.reload()
    assert.equal(await a.value('Width'), '71')
  })

  await step('offline', 'relaunch without name resolution: import, edit, save, export, no outside request', async () => {
    await begin()
    await app.stop()
    await app.start()
    await a.reload()
    await a.open('offline.png', photo)
    await a.set('Width', 25.4)
    await a.is(saved)
    same(unpack((await app.stored()).bytes).source, photo, 'artwork')
    await a.button('Export PNG').click()
    const png = PNG.sync.read(await a.download(() => a.button('Download PNG').click()))
    assert.deepEqual([png.width, png.height], [300, 200])
  })

  await step('library', 'two designs survive container replacement with independent history', async () => {
    await begin()
    // A unique project isolates the test from previous steps and the bundled samples.
    await a.button('Workspace').click()
    await a.page.locator('.shortcuts').getByRole('button', { name: 'New project', exact: true }).click()
    await a.page.getByLabel('Project name', { exact: true }).fill('Winter collection')
    await a.button('Create').click()
    await a.button('Import into project').waitFor()
    await a.open('First print.png', photo, { replace: false })
    await a.set('Width', 80)
    await a.set('Width', 89)
    await a.press('Undo')
    await a.is(saved)
    const first = (await app.stored()).bytes
    await a.button('Workspace').click()
    await a.button('Favorite First print').click()
    await a.page.locator('.desk .star[aria-pressed=true]').waitFor()
    await a.open('Second print.png', photo, { replace: false })
    await a.set('Width', 99)
    await a.is(saved)
    const second = (await app.stored()).bytes
    await a.page.close()
    await app.replace()
    a = await tabs(app.link())
    same((await app.stored()).bytes, second, 'active document after replacement')
    await a.button('Workspace').click()
    await a.button('Favorites').click()
    await a.button('Open First print.png').click()
    await a.page.locator('.filename strong', { hasText: 'First print.png' }).waitFor()
    await a.is(saved)
    same((await app.stored()).bytes, first, 'first document after replacement')
    await a.press('Redo')
    assert.equal(await a.value('Width'), '89')
    await a.is(saved)
    await a.button('Workspace').click()
    await a.button('Projects').click()
    await a.page.locator('.groups button', { hasText: 'Winter collection' }).click()
    await a.button('Open Second print.png').click()
    await a.page.locator('.filename strong', { hasText: 'Second print.png' }).waitFor()
    await a.is(saved)
    same((await app.stored()).bytes, second, 'second document after redo in first')
  })
  await step('backup', 'the portable copy opens in an isolated installation and in file mode', async () => {
    await begin()
    const before = [await a.settings(), await a.pixels()]
    await app.stop()
    const other = install('isolated')
    await other.start()
    const b = await (await session())(other.link())
    assert.equal((await other.stored()).bytes.length, 0)
    await b.open('backup.mdtf', backup, { replace: false, shows: 'diseño ñ.png' })
    await b.is(saved)
    assert.deepEqual([await b.settings(), await b.pixels()], before)
    same((await other.stored()).bytes, backup, 'restored copy')
    await other.stop()
    await app.start()
    const c = await (await session())(pathToFileURL(resolve('dist/index.html')).href)
    await c.open('backup.mdtf', backup, { replace: false, shows: 'diseño ñ.png' })
    assert.deepEqual([await c.settings(), await c.pixels()], before)
    same(await c.copy(), backup, 'copy from file mode')
  })

  assert.deepEqual(outside, [])
  assert.deepEqual(errors, [])
  assert.deepEqual(failures, [])
  pass(`no outside request or page error · Chromium ${browser.version()} · ${image ? 'container ' + image : 'service on this Mac, no container'}`) // prettier-ignore
} finally {
  await browser.close()
  for (const app of installs) await app.remove()
  if (existsSync(work)) rmSync(work, { recursive: true })
}
