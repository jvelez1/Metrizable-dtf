// Execute the shipped single-file app and its real inline worker in a DOM harness.
// Only browser-native UI/device APIs are stubbed. SVG rendering, WASM and PNG encoding are real.
import { PNG } from 'pngjs'
import { JSDOM } from 'jsdom'
import assert from 'node:assert/strict'
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { inflateSync } from 'node:zlib'
import { runInNewContext } from 'node:vm'
import { setTimeout as wait } from 'node:timers/promises'

const live = process.argv.includes('--share') ? await import('./mcp-host.mjs') : null
const host = await live?.fixture()
const html = readFileSync('dist/index.html', 'utf8')
const dom = new JSDOM(html, {
  url: host ? 'http://127.0.0.1:3847/#key=fixture' : 'file:///tmp/RomyDTF.html',
  runScripts: 'outside-only',
  pretendToBeVisual: true,
})
const { window: w } = dom
const { document } = w
const blobs = new Map(),
  files = new Map(),
  canvases = new Map()
w.URL.createObjectURL = (b) => {
  const key = 'blob:' + blobs.size
  blobs.set(key, b)
  return key
}
w.URL.revokeObjectURL = (k) => blobs.delete(k)
w.HTMLAnchorElement.prototype.click = function () {
  files.set(this.download, blobs.get(this.href))
}
w.HTMLDialogElement.prototype.showModal = function () {
  this.open = true
}
w.HTMLDialogElement.prototype.close = function () {
  this.open = false
}
w.HTMLCanvasElement.prototype.getContext = function () {
  return {
    drawImage: () => {},
    putImageData: (buf) => canvases.set(this, buf),
    getImageData: () => ({ data: [20, 40, 60, 220] }),
  }
}
class ImageData {
  constructor(data, width, height) {
    Object.assign(this, { data, width, height })
  }
}
class ResizeObserver {
  observe() {}
  unobserve() {}
  disconnect() {}
}
async function createImageBitmap(blob) {
  const decoded = PNG.sync.read(Buffer.from(await blob.arrayBuffer()), { checkCRC: true })
  return { ...decoded, close() {} }
}
class OffscreenCanvas {
  constructor(width, height) {
    Object.assign(this, { width, height })
  }
  getContext() {
    let input
    return {
      drawImage: (bitmap, x, y, w, h) => {
        assert.equal(bitmap.width, w)
        assert.equal(bitmap.height, h)
        input = bitmap.data
      },
      getImageData: () => ({ data: new Uint8ClampedArray(input) }),
    }
  }
}
class Worker {
  constructor(url, options) {
    assert.notEqual(options?.type, 'module', 'The offline worker must load from file URLs')
    const self = {
      URL: w.URL,
      location: { href: url },
      postMessage: (msg) => {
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
  async postMessage(data) {
    const self = await this.ready
    // Simulate renderer rejection after the editor has successfully inspected a valid SVG.
    if (data.source.name === 'render-failure.svg') data = { ...data, normalized: '<svg' }
    if (!this.closed) self.onmessage({ data })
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
w.eval(document.querySelector('script[type="module"]').textContent)
const button = (label) =>
  [...document.querySelectorAll('button')].find(
    (x) => x.textContent.trim() === label || x.getAttribute('aria-label') === label,
  )
const click = (label) => {
  const b = button(label)
  assert(b, label)
  assert(!b.disabled, label + ' was disabled')
  b.click()
}
async function until(fn) {
  for (let n = 0; n < 400; n++) {
    if (fn()) return
    await wait(15)
  }
  throw Error(document.body.textContent.slice(0, 2000))
}
await until(() => canvases.size === 2)
assert.equal(document.title, 'RomyDTF')
assert.equal(document.querySelector('header .brand').textContent.trim(), 'RomyDTF')
assert(document.body.textContent.includes('Summit Trail Club.svg'))
if (host) {
  try {
    await live.exercise({ w, host, button, click, files, until })
  } finally {
    w.close()
    await host.close()
  }
  process.exit(0)
}
const canvas = [...document.querySelectorAll('canvas')]
assert.notDeepEqual(
  canvases.get(canvas[0]).data.slice(1000000, 1100000),
  canvases.get(canvas[1]).data.slice(1000000, 1100000),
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
const set = (name, value) => {
  const input = document.querySelector('[aria-label="' + name + '"]')
  input.value = value
  input.dispatchEvent(new w.Event('change', { bubbles: true }))
}
set('Width', '254,0')
await wait(2)
assert.equal(document.querySelector('[aria-label="Width"]').value, '254')
click('Undo')
await wait(1)
assert.equal(document.querySelector('[aria-label="Width"]').value, '280')
click('Redo')
await wait(1)
assert.equal(document.querySelector('[aria-label="Width"]').value, '254')
click('Black')
click('White')
click('Custom')
click('Glow & neon')
await until(() => !button('Export PNG').disabled)
click('Save project')
await until(() => files.size === 1)
const [name, project] = [...files][0]
assert(name.endsWith('.mdtf'))
const upload = async (blob, name) => {
  const file = document.querySelector('input[type=file]')
  Object.defineProperty(file, 'files', {
    value: [{ size: blob.size, name, arrayBuffer: () => blob.arrayBuffer() }],
    configurable: true,
  })
  file.dispatchEvent(new w.Event('change', { bubbles: true }))
  await wait(50)
}
await upload(new Blob(['<svg xmlns="http://www.w3.org/2000/svg"><script/></svg>']), 'unsafe.svg')
assert(document.querySelector('.toast').textContent.includes('blocked'))
const oldPixels = canvases.get(canvas[1])
const currentName = () => document.querySelector('.filename strong').textContent
const validSvg = (width) =>
  new Blob([
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}mm" height="${width}mm"><rect width="100%" height="100%" fill="red"/></svg>`,
  ])
await upload(validSvg(12), 'render-failure.svg')
await until(() => document.querySelector('.toast')?.textContent.includes('Could not render'))
assert.equal(currentName(), 'Summit Trail Club.svg')
assert.equal(canvases.get(canvas[1]), oldPixels)
assert(!document.querySelector('dialog').open)
assert(!button('Export PNG').disabled)
click('Undo')
await wait(1)
assert.equal(button('Glow & neon').getAttribute('aria-checked'), 'false')
click('Redo')
await until(() => !button('Export PNG').disabled)
assert.equal(button('Glow & neon').getAttribute('aria-checked'), 'true')

// Intact chunk boundaries and dimensions, invalid PNG bit depth.
const png = PNG.sync.write(new PNG({ width: 20, height: 20 }))
png[24] = 0
const unreadable = new Blob([png])
for (const [language, msg] of [
  ['EN', 'Unable to read this PNG.'],
  ['ES', 'No se puede leer este PNG.'],
]) {
  await upload(unreadable, 'broken.png')
  await until(() => document.querySelector('.toast')?.textContent.includes(msg))
  assert.equal(currentName(), 'Summit Trail Club.svg')
  assert(!document.querySelector('dialog').open)
  click(language)
  await wait(1)
}

// A blocked output size must not let an unreadable source replace the document.
await upload(validSvg(700), 'render-failure.svg')
await until(() => document.querySelector('.toast')?.textContent.includes('Could not render'))
assert.equal(currentName(), 'Summit Trail Club.svg')
assert(!document.querySelector('dialog').open)

await upload(validSvg(700), 'oversized.svg')
await until(() => document.querySelector('dialog').open && button('Replace'))
click('Replace')
await until(() => document.querySelector('.canvasError')?.textContent.includes('25 MP'))
assert.equal(currentName(), 'oversized.svg')
assert.equal(document.querySelector('[aria-label="Width"]').value, '700')
assert(canvas.every((c) => c.width === 0))
assert(button('Export PNG').disabled)
set('Width', '25.4')
await until(() => !button('Export PNG').disabled)
assert.equal(canvases.get(canvas[0]).width, 300)
assert.deepEqual([...canvases.get(canvas[0]).data.slice(0, 4)], [255, 0, 0, 255])
console.log('PASS failed SVG keeps history, PNG decode errors in EN/ES, oversized artwork recovers')
await upload(project, name)
await until(() => document.querySelector('dialog').open && button('Replace'))
click('Replace')
await wait(1)
await until(() => !button('Export PNG').disabled)
assert.equal(document.querySelector('[aria-label="Width"]').value, '254')
assert.equal(canvases.get(canvas[0]).height, 1800)
click('Exact preview')
await wait(5)
await until(() => canvases.get(canvas[0]).height === 3429 && !button('Export PNG').disabled)
click('Preflight')
await wait(10)
assert(document.body.textContent.includes('Screen cell'))
click('Export PNG')
await wait(1)
click('Download PNG')
await until(() => files.size === 2)
const [pngName, pngFile] = [...files][1]
const bytes = Buffer.from(await pngFile.arrayBuffer())
assert(pngName.endsWith('.png'))
assert.equal(bytes.readUInt32BE(16), 3000)
assert.equal(bytes.readUInt32BE(20), 3429)
assert.equal(bytes[25], 6)
let data, ppm
for (let i = 8; i < bytes.length;) {
  const n = bytes.readUInt32BE(i),
    type = bytes.toString('utf8', i + 4, i + 8)
  if (type === 'pHYs') ppm = bytes.readUInt32BE(i + 8)
  if (type === 'IDAT') data = inflateSync(bytes.subarray(i + 8, i + 8 + n))
  i += n + 12
}
assert.equal(ppm, 11811)
assert.equal(data.length, 12001 * 3429)
assert.equal(data[4], 0)
const decoded = PNG.sync.read(bytes, { checkCRC: true })
const pixels = canvases.get(canvas[1]).data
assert.equal(decoded.data.length, pixels.length)
assert.equal(Buffer.compare(decoded.data, Buffer.from(pixels)), 0)
const fixture = new PNG({ width: 12, height: 6 })
for (let i = 0; i < fixture.data.length; i += 4) fixture.data.set([250, 66, 33, i % 12 === 0 ? 0 : 255], i)
await upload(new Blob([PNG.sync.write(fixture)]), 'small.png')
await until(() => document.querySelector('dialog').open && button('Replace'))
click('Replace')
await wait(10)
await until(() => !button('Export PNG').disabled)
assert.equal(canvases.get(canvas[1]).width, 12)
assert.equal(canvases.get(canvas[1]).height, 6)
assert.equal(Buffer.compare(fixture.data, Buffer.from(canvases.get(canvas[1]).data)), 0)
mkdirSync('test-results', { recursive: true })
writeFileSync('test-results/export.png', bytes)
console.log(
  'PASS offline bundle, real SVG worker, split view, EN/ES, sizes, undo/redo, all knockouts, protections, rejected script, .mdtf reload, preflight, small PNG import, transparent PNG equals full preview',
  bytes.length,
  'bytes',
)
w.close()
