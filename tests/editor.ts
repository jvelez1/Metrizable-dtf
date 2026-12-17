// Execute the shipped single-file app and its real inline worker in a DOM harness.
// Only browser-native UI/device APIs are stubbed. SVG rendering, WASM and PNG encoding are real.
import { PNG } from 'pngjs'
import { JSDOM } from 'jsdom'
import assert from 'node:assert/strict'
import { readFileSync, writeFileSync, mkdirSync, copyFileSync } from 'node:fs'
import { inflateSync } from 'node:zlib'
import { runInNewContext } from 'node:vm'
import { setTimeout as wait } from 'node:timers/promises'

const migration = process.argv.includes('--library-migration')
const libraryTest =
  migration || process.argv.includes('--library-write') || process.argv.includes('--library-restore')
const restart = process.argv.includes('--library-restore')
let folder: string | undefined
if (libraryTest) {
  const root = process.env.ROMY_FIXTURE_ROOT
  assert(root)
  folder = root + (migration ? '/migration' : restart ? '/restore' : '/write')
  mkdirSync(folder)
  if (migration) copyFileSync('tests/fixtures/v1-e982020.mdtf', folder + '/current.mdtf')
  if (restart) copyFileSync(root + '/backup.sqlite3', folder + '/workspace.sqlite3')
}
const automatic = process.argv.includes('--live')
const live =
  libraryTest || automatic || process.argv.includes('--share') ? await import('./mcp-host') : null
const host = await live?.fixture(folder)
const html = readFileSync('dist/index.html', 'utf8')
const dom = new JSDOM(html, {
  url: host ? 'http://127.0.0.1:3847/#key=fixture' + (automatic ? '&live=1' : '') : 'file:///tmp/RomyDTF.html',
  runScripts: 'outside-only',
  pretendToBeVisual: true,
})
const { window: w } = dom
const { document } = w

// What the stubbed 2D context hands back to the editor, and what the test reads.
type Painted = { data: Uint8ClampedArray; width: number; height: number }
type Bitmap = { width: number; height: number; data: Buffer; close(): void }

const blobs = new Map<string, Blob>(),
  files = new Map<string, Blob>(),
  canvases = new Map<HTMLCanvasElement, Painted>()
w.URL.createObjectURL = (b: Blob) => {
  const key = 'blob:' + blobs.size
  blobs.set(key, b)
  return key
}
w.URL.revokeObjectURL = (k: string) => {
  blobs.delete(k)
}
// Object.assign installs each double without asserting it over the real DOM type.
Object.assign(w.HTMLAnchorElement.prototype, {
  click(this: HTMLAnchorElement) {
    const blob = blobs.get(this.href)
    assert(blob, 'download without a known blob URL')
    files.set(this.download, blob)
  },
})
Object.assign(w.HTMLDialogElement.prototype, {
  showModal(this: HTMLDialogElement) {
    this.open = true
  },
  close(this: HTMLDialogElement) {
    this.open = false
  },
})
Object.assign(w.HTMLCanvasElement.prototype, {
  toDataURL: () => "data:image/png;base64,",
  getContext(this: HTMLCanvasElement) {
    return {
      drawImage: () => {},
      putImageData: (buf: Painted) => canvases.set(this, buf),
      getImageData: () => ({ data: [20, 40, 60, 220] }),
    }
  },
})
// Only the (data, width, height) form the editor uses for a rendered frame. The
// (width, height) form exists in the DOM but the harness never reaches it.
class ImageData {
  constructor(
    readonly data: Uint8ClampedArray,
    readonly width: number,
    readonly height: number,
  ) {}
}
class ResizeObserver {
  observe() {}
  unobserve() {}
  disconnect() {}
}
async function createImageBitmap(blob: Blob): Promise<Bitmap> {
  const decoded = PNG.sync.read(Buffer.from(await blob.arrayBuffer()), { checkCRC: true })
  return { ...decoded, close() {} }
}
class OffscreenCanvas {
  constructor(
    readonly width: number,
    readonly height: number,
  ) {}
  getContext() {
    let input: Buffer | undefined
    return {
      drawImage: (bitmap: Bitmap, _x: number, _y: number, w: number, h: number) => {
        assert.equal(bitmap.width, w)
        assert.equal(bitmap.height, h)
        input = bitmap.data
      },
      getImageData: () => ({ data: new Uint8ClampedArray(input!) }),
    }
  }
}
type WorkerSelf = {
  URL: typeof w.URL
  location: { href: string }
  postMessage: (msg: unknown) => void
  onmessage?: (event: { data: unknown }) => void
}
type WorkerTask = { source: { name: string } }
class Worker {
  closed = false
  onmessage: (event: { data: unknown }) => void = () => {}
  ready: Promise<WorkerSelf>
  constructor(url: string, options?: { type?: string }) {
    assert.notEqual(options?.type, 'module', 'The offline worker must load from file URLs')
    const self: WorkerSelf = {
      URL: w.URL,
      location: { href: url },
      postMessage: (msg: unknown) => {
        if (!this.closed) this.onmessage({ data: msg })
      },
    }
    this.ready = (blobs.get(url) ?? new Blob([decodeURIComponent(url.slice(url.indexOf(',') + 1))]))
      .text()
      .then((code) => {
        runInNewContext(code, {
          self,
          OffscreenCanvas,
          createImageBitmap,
          URL: w.URL,
          Blob,
          TextDecoder,
          TextEncoder,
          WebAssembly,
          Uint8Array,
          Uint32Array,
          Uint8ClampedArray,
          ArrayBuffer,
          DataView,
          atob,
          console,
          Response,
          Request,
          fetch:
            host?.request ??
            (() => {
              throw Error('Network access')
            }),
        })
        return self
      })
  }
  addEventListener() {}
  async postMessage(data: WorkerTask) {
    const self = await this.ready
    // Simulate renderer rejection after the editor has successfully inspected a valid SVG.
    const task = data.source.name === 'render-failure.svg' ? { ...data, normalized: '<svg' } : data
    if (!this.closed) self.onmessage?.({ data: task })
  }
  terminate() {
    this.closed = true
  }
}
Object.assign(w, {
  createImageBitmap,
  Worker,
  ImageData,
  ResizeObserver,
  Blob,
  TextEncoder,
  TextDecoder,
  structuredClone,
  DataView,
  ArrayBuffer,
  Uint8Array,
  Uint8ClampedArray,
  Uint32Array,
})
Object.defineProperty(w.crypto, 'subtle', { value: crypto.subtle })
if (host) Object.assign(w, { fetch: host.request, AbortController, AbortSignal })
if (libraryTest)
  Object.assign(w, {
    IntersectionObserver: class {
      constructor(private callback: (entries: { isIntersecting: boolean }[]) => void) {}
      observe() {
        this.callback([{ isIntersecting: true }])
      }
      disconnect() {}
    },
  })
const bundle = document.querySelector('script[type="module"]')
assert(bundle?.textContent, 'dist/index.html must inline the editor module')
w.eval(bundle.textContent)
const button = (label: string) =>
  [...document.querySelectorAll('button')].find(
    (x) => x.textContent?.trim() === label || x.getAttribute('aria-label') === label,
  )
const click = (label: string) => {
  const b = button(label)
  assert(b, label)
  assert(!b.disabled, label + ' was disabled')
  b.click()
}
async function until(fn: () => boolean) {
  for (let n = 0; n < 400; n++) {
    if (fn()) return
    await wait(15)
  }
  throw Error(document.body.textContent?.slice(0, 2000))
}
const text = (selector: string) => document.querySelector(selector)?.textContent ?? ''
const field = (name: string) => {
  const input = document.querySelector<HTMLInputElement>('[aria-label="' + name + '"]')
  assert(input, name + ' field is missing')
  return input
}
const painted = (canvas: HTMLCanvasElement) => {
  const image = canvases.get(canvas)
  assert(image, 'the canvas was never painted')
  return image
}
await until(() => canvases.size === 2)
assert.equal(document.title, 'RomyDTF')
assert.equal(text('header .brand').trim(), 'RomyDTF')
if (!restart && !migration) assert(document.body.textContent?.includes('Summit Trail Club.svg'))
if (process.argv.includes('--workspace')) {
  const { exerciseWorkspace } = await import('./workspace')
  await exerciseWorkspace({ w, button, click, files, until })
  w.close()
  process.exit(0)
}
if (host) {
  assert(live)
  try {
    const harness = { w, host, button, click, files, until }
    if (libraryTest) await (await import('./library')).exerciseLibrary(harness, restart)
    else if (automatic) await live.exerciseLive(harness)
    else await live.exercise(harness)
  } finally {
    w.close()
    await host.close()
  }
  process.exit(0)
}
const canvas = [...document.querySelectorAll('canvas')]
const [front, back] = canvas
assert(front && back, 'the editor must render two canvases')
assert.notDeepEqual(
  painted(front).data.slice(1000000, 1100000),
  painted(back).data.slice(1000000, 1100000),
)
click('Split')
await wait(1)
assert(document.querySelector('input.wipe'))
click('Processed')
click('EN')
await wait(1)
assert.equal(document.documentElement.lang, 'es')
assert(button('Exportar PNG'))
click('ES')
await wait(1)
const set = (name: string, value: string) => {
  const input = field(name)
  input.value = value
  input.dispatchEvent(new w.Event('change', { bubbles: true }))
}
set('Width', '254,0')
await wait(2)
assert.equal(field('Width').value, '254')
click('Undo')
await wait(1)
assert.equal(field('Width').value, '280')
click('Redo')
await wait(1)
assert.equal(field('Width').value, '254')
click('Black')
click('White')
click('Custom')
click('Glow & neon')
await until(() => button('Export PNG')?.disabled === false)
click('Save project')
await until(() => files.size === 1)
const saved = [...files][0]
assert(saved)
const [name, project] = saved
assert(name.endsWith('.mdtf'))
const upload = async (blob: Blob, name: string) => {
  const file = document.querySelector('input[type=file]')
  assert(file, 'the editor must offer a file input')
  Object.defineProperty(file, 'files', {
    value: [{ size: blob.size, name, arrayBuffer: () => blob.arrayBuffer() }],
    configurable: true,
  })
  file.dispatchEvent(new w.Event('change', { bubbles: true }))
  await wait(50)
}
await upload(new Blob(['<svg xmlns="http://www.w3.org/2000/svg"><script/></svg>']), 'unsafe.svg')
assert(text('.toast').includes('blocked'))
const oldPixels = painted(back)
const currentName = () => text('.filename strong')
const validSvg = (width: number) =>
  new Blob([
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}mm" height="${width}mm"><rect width="100%" height="100%" fill="red"/></svg>`,
  ])
await upload(validSvg(12), 'render-failure.svg')
await until(() => text('.toast').includes('Could not render'))
assert.equal(currentName(), 'Summit Trail Club.svg')
assert.equal(painted(back), oldPixels)
assert(!document.querySelector('dialog')?.open)
assert(button('Export PNG')?.disabled === false)
click('Undo')
await wait(1)
assert.equal(button('Glow & neon')?.getAttribute('aria-checked'), 'false')
click('Redo')
await until(() => button('Export PNG')?.disabled === false)
assert.equal(button('Glow & neon')?.getAttribute('aria-checked'), 'true')

// Intact chunk boundaries and dimensions, invalid PNG bit depth.
const broken = PNG.sync.write(new PNG({ width: 20, height: 20 }))
broken[24] = 0
// Copy out of Buffer: a Blob part must be backed by a plain ArrayBuffer.
const unreadable = new Blob([new Uint8Array(broken)])
for (const [language, msg] of [
  ['EN', 'Unable to read this PNG.'],
  ['ES', 'No se puede leer este PNG.'],
] as const) {
  await upload(unreadable, 'broken.png')
  await until(() => text('.toast').includes(msg))
  assert.equal(currentName(), 'Summit Trail Club.svg')
  assert(!document.querySelector('dialog')?.open)
  click(language)
  await wait(1)
}

// A blocked output size must not let an unreadable source replace the document.
await upload(validSvg(700), 'render-failure.svg')
await until(() => text('.toast').includes('Could not render'))
assert.equal(currentName(), 'Summit Trail Club.svg')
assert(!document.querySelector('dialog')?.open)

await upload(validSvg(700), 'oversized.svg')
await until(() => !!document.querySelector('dialog')?.open && !!button('Replace'))
click('Replace')
await until(() => text('.canvasError').includes('40 MP'))
assert.equal(currentName(), 'oversized.svg')
assert.equal(field('Width').value, '700')
assert(canvas.every((c) => c.width === 0))
assert(button('Export PNG')?.disabled)
set('Width', '25.4')
await until(() => button('Export PNG')?.disabled === false)
assert.equal(painted(front).width, 300)
assert.deepEqual([...painted(front).data.slice(0, 4)], [255, 0, 0, 255])
console.log('PASS failed SVG keeps history, PNG decode errors in EN/ES, oversized artwork recovers')
await upload(project, name)
await until(() => !!document.querySelector('dialog')?.open && !!button('Replace'))
click('Replace')
await wait(1)
await until(() => button('Export PNG')?.disabled === false)
assert.equal(field('Width').value, '254')
assert.equal(painted(front).height, 1800)
click('Exact preview')
await wait(5)
await until(() => painted(front).height === 3429 && button('Export PNG')?.disabled === false)
click('Preflight')
await wait(10)
assert(document.body.textContent?.includes('Screen cell'))
click('Export PNG')
await wait(1)
click('Download PNG')
await until(() => files.size === 2)
const exported = [...files][1]
assert(exported)
const [pngName, pngFile] = exported
const bytes = Buffer.from(await pngFile.arrayBuffer())
assert(pngName.endsWith('.png'))
assert.equal(bytes.readUInt32BE(16), 3000)
assert.equal(bytes.readUInt32BE(20), 3429)
assert.equal(bytes[25], 6)
let data: Buffer | undefined, ppm: number | undefined
for (let i = 8; i < bytes.length; ) {
  const n = bytes.readUInt32BE(i),
    type = bytes.toString('utf8', i + 4, i + 8)
  if (type === 'pHYs') ppm = bytes.readUInt32BE(i + 8)
  if (type === 'IDAT') data = inflateSync(bytes.subarray(i + 8, i + 8 + n))
  i += n + 12
}
assert.equal(ppm, 11811)
assert.equal(data?.length, 12001 * 3429)
assert.equal(data?.[4], 0)
const decoded = PNG.sync.read(bytes, { checkCRC: true })
const pixels = painted(back).data
assert.equal(decoded.data.length, pixels.length)
assert.equal(Buffer.compare(decoded.data, Buffer.from(pixels)), 0)
const fixture = new PNG({ width: 12, height: 6 })
for (let i = 0; i < fixture.data.length; i += 4) fixture.data.set([250, 66, 33, i % 12 === 0 ? 0 : 255], i)
await upload(new Blob([new Uint8Array(PNG.sync.write(fixture))]), 'small.png')
await until(() => !!document.querySelector('dialog')?.open && !!button('Replace'))
click('Replace')
await wait(10)
await until(() => button('Export PNG')?.disabled === false)
assert.equal(painted(back).width, 12)
assert.equal(painted(back).height, 6)
assert.equal(Buffer.compare(fixture.data, Buffer.from(painted(back).data)), 0)
mkdirSync('test-results', { recursive: true })
writeFileSync('test-results/export.png', bytes)
console.log(
  'PASS offline bundle, real SVG worker, split view, EN/ES, sizes, undo/redo, all knockouts, protections, rejected script, .mdtf reload, preflight, small PNG import, transparent PNG equals full preview',
  bytes.length,
  'bytes',
)
w.close()
