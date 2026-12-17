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
  libraryTest || automatic || process.argv.includes('--variants') || process.argv.includes('--share') ? await import('./mcp-host') : null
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
    const canvas = this
    return {
      drawImage: () => {},
      putImageData: (buf: Painted) => canvases.set(this, buf),
      getImageData: (x: number, y: number) => {
        const start = (y * canvas.width + x) * 4
        return { data: canvases.get(canvas)?.data.slice(start, start + 4) ?? [20, 40, 60, 220] }
      },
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
type WorkerTask = { source?: { name: string } }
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
    const task = data.source?.name === 'render-failure.svg' ? { ...data, normalized: '<svg' } : data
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
if (process.argv.includes('--garment')) {
  // Native image decoding is covered in Playwright. Feed constant grey fabric
  // to the real inline worker here to exercise the editor without Chromium.
  Object.assign(w, { Image: class {
    naturalWidth = 1254
    naturalHeight = 1254
    src = ''
    async decode() { assert(this.src.startsWith('data:image/webp;base64,')) }
  } })
  const getContext = w.HTMLCanvasElement.prototype.getContext
  Object.assign(w.HTMLCanvasElement.prototype, {
    getContext(this: HTMLCanvasElement) {
      if (this.getAttribute('aria-label') !== 'Garment mockup') return Reflect.apply(getContext, this, ['2d'])
      const fabric = new Uint8ClampedArray(1254 * 1254 * 4).fill(124)
      for (let i = 3; i < fabric.length; i += 4) fabric[i] = 255
      return {
        drawImage() {}, clearRect() {},
        getImageData: () => ({ data: fabric }),
        putImageData: (image: Painted) => canvases.set(this, image),
      }
    },
  })
  const ready = async () => until(() => button('Apply placement')?.disabled === false)
  const open = async () => {
    await wait(0)
    await until(() => button('Garment Studio')?.disabled === false)
    click('Garment Studio')
    await ready()
  }
  async function print() {
    files.clear()
    await until(() => button('Export PNG')?.disabled === false)
    click('Export PNG')
    await until(() => button('Download PNG')?.disabled === false)
    click('Download PNG')
    await until(() => files.size === 1)
    const [file] = files.values()
    return Buffer.from(await file.arrayBuffer())
  }
  if (automatic && host && live) {
    const png = PNG.sync.write(new PNG({width:8,height:8})).toString('base64')
    w.HTMLCanvasElement.prototype.toDataURL = () => 'data:image/png;base64,' + png
    try { await live.exerciseGarment({w,host,button,click,files,until},png) }
    finally { w.close(); await host.close() }
    process.exit(0)
  }
  const original = await print()
  await open()
  const main = document.querySelector<HTMLCanvasElement>('canvas[aria-label="Garment mockup"]')
  assert(main)
  const dark = canvases.get(main)
  assert(dark)
  click('L')
  click('Burgundy')
  await until(() => canvases.get(main) !== dark && button('Apply placement')?.disabled === false)
  assert.notEqual(canvases.get(main)?.data[0], dark.data[0])
  const shift = field('Horizontal offset')
  shift.value = '180'
  shift.dispatchEvent(new w.Event('change', { bubbles: true }))
  await until(() => text('dialog[open]').includes('Outside front panel'))
  click('Center artwork')
  await until(() => text('dialog[open]').includes('Inside front panel'))
  click('Apply placement')
  await until(() => !document.querySelector('dialog[open]'))
  assert.deepEqual(await print(), original)
  await open()
  assert.equal(button('L')?.getAttribute('aria-pressed'), 'true')
  assert.equal(button('Burgundy')?.getAttribute('aria-pressed'), 'true')
  const area = async (label: string) => {
    const b = [...document.querySelectorAll<HTMLButtonElement>('dialog[open] .zones button')].find(
      item => item.textContent?.trim() === label,
    )
    assert(b, label)
    b.click()
    await until(() => b.getAttribute('aria-pressed') === 'true')
    await ready()
  }
  const model = document.querySelector<HTMLSelectElement>('select[aria-label="Garment type"]')
  assert(model)
  for (const id of ['sweat-1', 'hood-1', 'crew-front-1']) {
    model.value = id
    model.dispatchEvent(new w.Event('change', { bubbles: true }))
    await wait(0)
    await ready()
    for (const label of ['XS', 'S', 'M', 'L', 'XL', 'XXL']) {
      click(label)
      await until(() => button(label)?.getAttribute('aria-pressed') === 'true')
      await ready()
    }
    await area('Back')
    assert.equal(field('Print width').value, '280')
    await area('Left sleeve')
    assert.equal(field('Print width').value, '65')
    const sleeveWidth = field('Print width')
    sleeveWidth.value = '53'
    sleeveWidth.dispatchEvent(new w.Event('change', { bubbles: true }))
    await area('Right sleeve')
    assert.equal(field('Print width').value, '65')
    await area('Back hem')
    assert.equal(field('Above hem').value, id === 'crew-front-1' ? '35' : '95')
    await area('Front hem')
    if (id === 'hood-1') assert(text('dialog[open]').includes('Check the kangaroo pocket.'))
    await area('Left sleeve')
    assert.equal(field('Print width').value, '53')
    await area('Front')
    assert.equal(field('Print width').value, '280')
  }
  const panel = document.querySelector<HTMLCanvasElement>('canvas[aria-label="Garment mockup"]')
  assert(panel)
  const combined = canvases.get(panel)
  assert(combined && text('dialog[open]').includes('6 prints'))
  await area('Right sleeve')
  assert.deepEqual(canvases.get(panel)?.data, combined.data)
  click('Remove print')
  await until(() => text('dialog[open]').includes('5 prints'))
  await ready()
  const removed = canvases.get(panel)
  assert(removed)
  let delta = 0
  for (let i=0; i<combined.data.length; i+=4) {
    if (combined.data[i] !== removed.data[i]) {
      delta++
      assert((i/4)%1254 < 350, 'removing the right sleeve changed a different print')
    }
  }
  assert(delta > 300)
  await area('Right sleeve')
  assert.deepEqual(canvases.get(panel)?.data,combined.data)
  await area('Back')
  const rear = canvases.get(panel)
  assert(rear)
  await area('Back hem')
  assert.deepEqual(canvases.get(panel)?.data,rear.data)
  click('Remove print')
  await until(() => text('dialog[open]').includes('5 prints'))
  await ready()
  assert.notDeepEqual(canvases.get(panel)?.data, rear.data)
  await area('Front')
  assert.deepEqual(canvases.get(panel)?.data,combined.data)
  await area('Left sleeve')
  const pick = document.querySelector<HTMLSelectElement>('#zone-design')
  assert(pick)
  const flower = Array.from(pick.options).find(o=>o.textContent?.includes('Dalia'))
  assert(flower)
  pick.value=flower.value
  pick.dispatchEvent(new w.Event('change',{bubbles:true}))
  await until(()=>text('dialog[open]').includes('independent copy'))
  await ready()
  const mixed=canvases.get(panel)
  assert(mixed)
  assert.notDeepEqual(mixed.data,combined.data)
  await area('Front')
  assert.equal(pick.value,'main')
  assert.deepEqual(canvases.get(panel)?.data,mixed.data)
  await area('Left sleeve')
  assert.match(pick.value,/^[a-f0-9]{64}$/)
  files.clear()
  click('Download print PNG')
  await until(()=>files.size===1)
  const [filename,file]=[...files][0]
  assert.equal(filename,'Dalia_left_53mm_300ppi.png')
  const sleeve=PNG.sync.read(Buffer.from(await file.arrayBuffer()))
  assert.equal(sleeve.width,626)
  assert.equal(sleeve.height,728)
  assert.equal(sleeve.data[3],0)
  await ready()
  click('Apply placement')
  await until(() => !document.querySelector('dialog[open]'))
  assert.deepEqual(await print(),original)
  await open()
  assert(text('dialog[open]').includes('5 prints'))
  assert.equal(field('Print width').value,'53')
  if(host) {
    await until(()=>document.body.textContent?.includes('Saved locally')===true)
    const saved=await host.request('/api/current',{headers:{Authorization:'Bearer fixture'}})
    const raw = new Uint8Array(await saved.arrayBuffer()).slice(8)
    Object.assign(globalThis, {DOMParser:w.DOMParser,XMLSerializer:w.XMLSerializer})
    const {load}=await import('../src/files')
    const restored=await load('stored.mdtf',raw)
    const active=restored.snapshots[restored.cursor].garment
    assert(active?.artwork?.left)
    assert.equal(restored.prints?.[active.artwork.left].source.name,'Dalia.svg')
    assert.equal(active.externalWidth,53)
    console.log('PASS mixed garment read back from disposable native catalog with original and sleeve artwork')
  }
  const reopened = document.querySelector<HTMLCanvasElement>('dialog[open] canvas')
  assert(reopened)
  assert.deepEqual(canvases.get(reopened)?.data,mixed.data)
  await area('Front')
  assert.equal(field('Print width').value,'280')
  assert.equal(document.querySelectorAll('dialog[open] .zones button.placed').length, 5)
  console.log('PASS combined prints, unchanged on selection, isolated removals, reopen and identical PNG')
  console.log('PASS three garments, six sizes, back, independent sleeves, both hems and hoodie pocket')
  const size = field('Print width')
  size.value = '2000'
  size.dispatchEvent(new w.Event('change', { bubbles: true }))
  await until(() => !!document.querySelector('dialog[open] [role=alert]'))
  assert(button('Apply placement')?.disabled)
  click('Reset placement')
  await ready()
  document.querySelector<HTMLButtonElement>('dialog[open] button[aria-label=Close]')?.click()
  await until(() => !document.querySelector('dialog[open]'))
  click('Undo')
  await until(() => button('Redo')?.disabled === false)
  await open()
  assert.equal(document.querySelectorAll('dialog[open] .zones button.placed').length, 1)
  document.querySelector<HTMLButtonElement>('dialog[open] button[aria-label=Close]')?.click()
  await until(() => !document.querySelector('dialog[open]'))
  click('Undo')
  await open()
  assert.equal(button('M')?.getAttribute('aria-pressed'), 'true')
  console.log('PASS garment worker, fit warnings, recovery, independent placement, undo and identical production PNG')
  w.close()
  await host?.close()
  process.exit(0)
}
if (process.argv.includes('--variants') || process.argv.includes('--variants-file')) {
  try {
    await (await import('./variants')).exerciseVariants({ w, click, button, files, until, host })
  } finally {
    w.close()
    await host?.close()
  }
  process.exit(0)
}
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
// The fixture has four isolated two-pixel stripes separated by transparent columns.
click('Effects')
await until(() => !!button('Pick on artwork'))
const readyStudio = async () => {
  await wait(5)
  await until(() => button('Export PNG')?.disabled === false)
}
assert.equal(button('Gold')?.disabled, false)
click('Gold')
await readyStudio()
const globalGold = painted(back).data.slice()
assert.equal(button('Studio')?.getAttribute('aria-pressed'), 'true')
assert.equal(document.querySelectorAll('.gold button').length, 7)
click('Classic')
await readyStudio()
assert.notDeepEqual(painted(back).data, globalGold)
assert.equal(document.querySelector('input[aria-label="Light angle"]'), null)
click('Studio')
await readyStudio()
assert.deepEqual(painted(back).data, globalGold)
click('Rose gold')
await readyStudio()
const rose = painted(back).data.slice()
assert.notDeepEqual(rose, globalGold)
const key = field('Light angle')
key.value = '343'
key.dispatchEvent(new w.Event('input', { bubbles: true }))
key.dispatchEvent(new w.Event('change', { bubbles: true }))
await readyStudio()
assert.notDeepEqual(painted(back).data, rose)
click('Undo')
await readyStudio()
assert.deepEqual(painted(back).data, rose)
for (let i = 0; i < 3; i++) {
  click('Undo')
  await readyStudio()
}
assert.deepEqual(painted(back).data, globalGold)
console.log('PASS Classic, Studio, rose gold, directional lighting and reversible controls')
for (let i = 0; i < globalGold.length; i += 4) {
  assert.equal(globalGold[i + 3], fixture.data[i + 3])
  if (globalGold[i + 3]) assert.notDeepEqual(globalGold.slice(i, i + 3), painted(front).data.slice(i, i + 3))
}
click('Undo')
await readyStudio()
assert.deepEqual(painted(back).data, painted(front).data)
click('Pick on artwork')
await until(() => !!document.querySelector('.stage.picking'))
const stage = document.querySelector('.stage')
assert(stage)
Object.defineProperty(front, 'getBoundingClientRect', {
  value: () => ({ left: 0, top: 0, width: 120, height: 60 }),
})
stage.dispatchEvent(new w.MouseEvent('pointerdown', { button: 0, clientX: 15, clientY: 5, bubbles: true }))
await readyStudio()
const mask = document.querySelector<HTMLCanvasElement>('.maskOverlay')
assert(mask && !mask.hidden)
assert.equal(painted(mask).data[7], 186)
assert.equal(painted(mask).data[19], 155)
assert.deepEqual(Buffer.from(painted(back).data), fixture.data)
click('Gold')
await readyStudio()
const golden = painted(back).data.slice()
assert.notDeepEqual(golden.slice(4, 7), painted(front).data.slice(4, 7))
assert.deepEqual(golden.slice(12, 24), painted(front).data.slice(12, 24))
click('Chrome')
await readyStudio()
assert.notDeepEqual(painted(back).data, golden)
click('Undo')
await readyStudio()
assert.deepEqual(painted(back).data, golden)
click('Select all')
await readyStudio()
assert.deepEqual(painted(back).data, globalGold)
click('Undo')
await readyStudio()
assert.deepEqual(painted(back).data, golden)
click('Add layer')
await readyStudio()
click('Pick on artwork')
await until(() => !!document.querySelector('.stage.picking'))
stage.dispatchEvent(new w.MouseEvent('pointerdown', { button: 0, clientX: 45, clientY: 5, bubbles: true }))
await readyStudio()
click('Chrome')
await readyStudio()
const combined = painted(back).data.slice()
assert.deepEqual(combined.slice(4, 12), golden.slice(4, 12))
assert.notDeepEqual(combined.slice(16, 24), golden.slice(16, 24))
assert.deepEqual(combined.slice(28, 48), golden.slice(28, 48))
click('Hide layer 2')
await readyStudio()
assert.deepEqual(painted(back).data, golden)
click('Show layer 2')
await readyStudio()
assert.deepEqual(painted(back).data, combined)
click('Delete layer')
await readyStudio()
assert.deepEqual(painted(back).data, golden)
click('Show mask')
await readyStudio()
click('Export PNG')
await wait(5)
click('Download PNG')
await until(() => [...files.keys()].some((n) => n.startsWith('small_')))
const effectPNG = [...files].find(([n]) => n.startsWith('small_'))?.[1]
assert(effectPNG)
assert.deepEqual(PNG.sync.read(Buffer.from(await effectPNG.arrayBuffer())).data, Buffer.from(golden))
click('Save project')
await until(() => files.has('small.mdtf'))
const effectFile = files.get('small.mdtf')
assert(effectFile)
click('Delete layer')
await readyStudio()
assert.deepEqual(painted(back).data, painted(front).data)
await upload(effectFile, 'small.mdtf')
await until(() => !!button('Replace') && !!document.querySelector('dialog[open]'))
click('Replace')
await readyStudio()
assert.deepEqual(painted(back).data, golden)
click('Effects')
await wait(5)
click('Color')
await wait(5)
const swatch = field('Selection color')
swatch.value = '#fa4221'
swatch.dispatchEvent(new w.Event('input', { bubbles: true }))
click('Use color')
await readyStudio()
click('Remove')
await readyStudio()
assert(painted(back).data.every((v, i) => i % 4 !== 3 || !v))
click('Invert')
await readyStudio()
assert.deepEqual(painted(back).data, painted(front).data)
click('Delete layer')
await readyStudio()
const pointer = (type: string, x: number, y: number) =>
  stage.dispatchEvent(new w.MouseEvent(type, { button: 0, clientX: x, clientY: y, bubbles: true }))
click('Brush')
await wait(5)
click('Paint on artwork')
await wait(5)
pointer('pointerdown', 15, 5)
pointer('pointermove', 15, 25)
pointer('pointerup', 15, 55)
await readyStudio()
click('Gold')
await readyStudio()
assert.notDeepEqual(painted(back).data.slice(4, 7), painted(front).data.slice(4, 7))
assert.deepEqual(painted(back).data.slice(16, 19), painted(front).data.slice(16, 19))
click('Lasso')
await wait(5)
click('Draw on artwork')
await wait(5)
pointer('pointerdown', 32, 1)
pointer('pointermove', 59, 1)
pointer('pointermove', 59, 59)
pointer('pointerup', 32, 59)
await readyStudio()
click('Chrome')
await readyStudio()
assert.deepEqual(painted(back).data.slice(4, 7), painted(front).data.slice(4, 7))
assert.notDeepEqual(painted(back).data.slice(16, 19), painted(front).data.slice(16, 19))
// Object choices come first. The same color appears in every shape, so
// picking one thumbnail must not turn into a global color selection.
const shapes = Array.from({ length: 5 }, (_, i) =>
  '<rect x="' + i * 20 + '" width="16" height="50" fill="red"/>',
)
await upload(new Blob([
  '<svg xmlns="http://www.w3.org/2000/svg" width="25.4mm" height="12.7mm" viewBox="0 0 100 50">',
  ...shapes, '</svg>',
]), 'parts.svg')
await until(() => !!button('Replace') && !!document.querySelector('dialog[open]'))
click('Replace')
await readyStudio()
click('Effects')
await until(() => !!button('Object 1'))
assert.equal(document.querySelector('aside .scroll section')?.getAttribute('aria-label'), 'Selection')
assert.equal(button('SVG object')?.getAttribute('aria-pressed'), 'true')
assert.equal(document.querySelectorAll('.tiles img').length, 4)
assert.equal(button('Select all')?.getAttribute('aria-pressed'), 'true')
click('Next objects')
await wait(5)
assert.equal(document.querySelectorAll('.tiles img').length, 1)
click('Object 5')
await readyStudio()
assert.equal(button('Object 5')?.getAttribute('aria-pressed'), 'true')
click('Gold')
await readyStudio()
const pixel = (x: number) => painted(back).data.slice(x * 4, x * 4 + 4)
assert.equal(painted(back).width, 300)
assert.deepEqual(pixel(15), painted(front).data.slice(60, 64))
assert.notDeepEqual(pixel(255), painted(front).data.slice(1020, 1024))
click('Add layer')
await readyStudio()
const list = document.querySelector<HTMLSelectElement>('select[aria-label="Select object"]')
assert(list)
list.selectedIndex = 2
list.dispatchEvent(new w.Event('change', { bubbles: true }))
await readyStudio()
assert.equal(button('Object 2')?.getAttribute('aria-pressed'), 'true')
assert.equal(button('Hide mask')?.disabled, false)
console.log('PASS selection first, paged SVG thumbnails, isolated finish and direct object list')
const cards = [...document.querySelectorAll<HTMLImageElement>('.finishes img')]
assert.equal(cards.length, 12)
assert.equal(new Set(cards.map((img) => img.src)).size, 12)
for (const label of [
  'Liquid Chrome',
  'Holographic',
  'Puff 3D',
  'Neon Glow',
  'Cracked Ink',
  'Embroidery',
  'Glitter',
]) {
  click(label)
  await readyStudio()
  assert.equal(button(label)?.getAttribute('aria-pressed'), 'true')
  assert.equal(field('Effect scale').value, '100')
  assert.deepEqual(pixel(15), painted(front).data.slice(60, 64))
  assert.notDeepEqual(pixel(255), painted(front).data.slice(1020, 1024))
}
const flakes = painted(back).data.slice()
set('Effect color', '#4257ff')
await readyStudio()
assert.notDeepEqual(painted(back).data, flakes)
click('Reset color')
await readyStudio()
assert.deepEqual(painted(back).data, flakes)
set('Effect color', '#4257ff')
await readyStudio()
const scaleInput = field('Effect scale')
scaleInput.value = '159'
scaleInput.dispatchEvent(new w.Event('input', { bubbles: true }))
await readyStudio()
const customized = painted(back).data.slice()
click('No effect')
await readyStudio()
assert.equal(button('Object 2')?.getAttribute('aria-pressed'), 'true')
click('Undo')
await readyStudio()
assert.deepEqual(painted(back).data, customized)
click('Export PNG')
await wait(5)
click('Download PNG')
await until(() => [...files.keys()].some((n) => n.startsWith('parts_')))
const flakesFile = [...files].find(([n]) => n.startsWith('parts_'))?.[1]
assert(flakesFile)
assert.deepEqual(PNG.sync.read(Buffer.from(await flakesFile.arrayBuffer())).data, Buffer.from(customized))
click('Save project')
await until(() => files.has('parts.mdtf'))
const partsFile = files.get('parts.mdtf')
assert(partsFile)
click('Gold')
await readyStudio()
await upload(partsFile, 'parts.mdtf')
await until(() => !!button('Replace') && !!document.querySelector('dialog[open]'))
click('Replace')
await readyStudio()
assert.deepEqual(painted(back).data, customized)
click('Effects')
await wait(5)
assert.equal(field('Effect scale').value, '159')
assert.equal(field('Effect color').value, '#4257ff')
console.log('PASS seven effects, swatches, color reset, scale, remove, undo, PNG and project replay')
// Keep the object and the existing neighboring layer. Mix only on object 2.
click('Gold')
await readyStudio()
click('Rose gold')
await readyStudio()
const plainRose = painted(back).data.slice()
click('Combine effects')
await wait(5)
click('Glitter')
await readyStudio()
const glints = painted(back).data.slice()
assert.notDeepEqual(glints, plainRose)
assert.deepEqual(glints.slice(0, 60), plainRose.slice(0, 60))
assert.equal(button('Object 2')?.getAttribute('aria-pressed'), 'true')
assert.equal(field('Glitter · Strength').value, '75')
const mixInput = field('Glitter · Strength')
mixInput.value = '0'
mixInput.dispatchEvent(new w.Event('input', { bubbles: true }))
mixInput.dispatchEvent(new w.Event('change', { bubbles: true }))
await readyStudio()
assert.deepEqual(painted(back).data, plainRose)
click('Undo')
await readyStudio()
assert.deepEqual(painted(back).data, glints)
click('Puff 3D')
await readyStudio()
const raised = painted(back).data.slice()
click('Move up · Puff 3D')
await readyStudio()
assert.notDeepEqual(painted(back).data, raised)
click('Cracked Ink')
await readyStudio()
assert.equal(button('Holographic')?.disabled, true)
assert.equal(button('Classic'), undefined)
click('Remove from mix · Cracked Ink')
await readyStudio()
assert.equal(button('Holographic')?.disabled, false)
const mixture = painted(back).data.slice()
click('Clear mix')
await readyStudio()
assert.deepEqual(painted(back).data, plainRose)
click('Undo')
await readyStudio()
assert.deepEqual(painted(back).data, mixture)
files.clear()
click('Export PNG')
await until(() => button('Download PNG')?.disabled === false)
click('Download PNG')
await until(() => files.size === 1)
assert.deepEqual(PNG.sync.read(Buffer.from(await [...files.values()][0].arrayBuffer())).data, Buffer.from(mixture))
click('Save project')
await until(() => files.has('parts.mdtf'))
const mixedFile = files.get('parts.mdtf')
assert(mixedFile)
click('Clear mix')
await readyStudio()
await upload(mixedFile, 'parts.mdtf')
await until(() => !!button('Replace') && !!document.querySelector('dialog[open]'))
click('Replace')
await readyStudio()
assert.deepEqual(painted(back).data, mixture)
click('Effects')
await wait(5)
assert.equal(field('Glitter · Strength').value, '75')
console.log('PASS combined Studio effects on one SVG object, strength, reorder, limit, clear, undo, PNG and reopen')
click('EN')
await wait(2)
assert(button('Cromado') && button('Dorado') && button('Cromo líquido') && button('Bordado'))
assert(button('Combinar efectos') && button('Quitar mezcla') && field('Purpurina · Intensidad'))
console.log(
  'PASS whole artwork, connected mask, layers, hide, delete, undo, clean PNG, reopen, color, brush, lasso and ES',
)
mkdirSync('test-results', { recursive: true })
writeFileSync('test-results/export.png', bytes)
console.log(
  'PASS offline bundle, real SVG worker, split view, EN/ES, sizes, undo/redo, all knockouts, protections, rejected script, .mdtf reload, preflight, small PNG import, transparent PNG equals full preview',
  bytes.length,
  'bytes',
)
w.close()
