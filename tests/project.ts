// Issue #3 acceptance in a real Chromium: editable project recovery, warnings, cancellation and the final PNG.
// Opens the offline bundle from disk. Run after `npm run build`. Set CHROMIUM_PATH to use an installed browser.
import { chromium } from 'playwright'
import { createHash } from 'node:crypto'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'
import { resolve } from 'node:path'
import { insertChunk } from './png-fixture.mjs'
import { PNG } from 'pngjs'
import assert from 'node:assert/strict'
import type { Page } from 'playwright'
import type { PNG as PNGImage } from 'pngjs'
import type { Settings } from '../src/model'

const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH })
const pass = (text: string) => console.log('PASS', text)
const errors: string[] = [],
  outside: string[] = []
try {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, offline: true })
  context.setDefaultTimeout(30000)
  type Meta = { name: string; snapshots: Settings[]; cursor: number; confirmed?: boolean }
  // The page records whether the editor claimed the shortcut, for the test to read back.
  type KeyLog = Window & { handled?: boolean }
  // The newest undo step. Every project saved here has at least one.
  const latest = (meta: Meta) => {
    const step = meta.snapshots.at(-1)
    assert(step, 'the project has no undo steps')
    return step
  }
  // tab() assigns all three before the first step runs.
  let page!: Page, dialogs!: string[], downloads!: string[]
  const tab = async () => {
    page = await context.newPage()
    dialogs = []
    downloads = []
    page.on('pageerror', (e) => errors.push(e.message))
    page.on('console', (m) => m.type() === 'error' && errors.push(m.text()))
    page.on('request', (r) => {
      if (!/^(file|blob|data):/.test(r.url())) outside.push(r.url())
    })
    page.on('download', (d) => downloads.push(d.suggestedFilename()))
    page.on('dialog', (d) => {
      dialogs.push(d.type())
      d.accept()
    })
    await page.goto(pathToFileURL(resolve('dist/index.html')).href)
    await ready()
  }
  // Closes like a person would, so the unsaved-changes prompt can appear.
  const close = async () => {
    const closed = page.waitForEvent('close')
    await page.close({ runBeforeUnload: true })
    await closed
    return dialogs
  }
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  const toggle = (name: string) => page.getByRole('switch', { name, exact: true })
  const field = (label: string) => page.getByLabel(label, { exact: true })
  const value = (label: string) => field(label).inputValue()
  const artwork = () => page.locator('.filename strong').textContent()
  const status = async () => (await page.locator('.local').textContent())?.trim()
  const modal = () => page.locator('dialog')
  const ready = async () => {
    await page.waitForTimeout(30)
    await page.waitForFunction(
      () => !document.querySelector('footer .spin') && document.querySelector('header .primary:enabled'),
    )
  }
  const type = async (label: string, v: string | number) => {
    await field(label).fill(String(v))
    await field(label).press('Enter')
  }
  const set = async (label: string, v: string | number) => {
    await type(label, v)
    await ready()
  }
  const slide = async (label: string, v: string | number) => {
    await field(label).fill(String(v))
    await ready()
  }
  const press = async (name: string) => {
    await button(name).click()
    await ready()
  }
  const downloaded = async (action: () => Promise<unknown>) => {
    const next = page.waitForEvent('download')
    await action()
    const file = await next
    const path = await file.path()
    assert(path, 'the download must have a local path')
    return { name: file.suggestedFilename(), bytes: readFileSync(path) }
  }
  const save = () => downloaded(() => button('Save project').click())
  const exportPNG = async () => {
    await button('Export PNG').click()
    const file = await downloaded(() => button('Download PNG').click())
    await modal().waitFor({ state: 'hidden' })
    return file
  }
  // Uses the visible button and the file chooser it opens.
  const choose = async (name: string, buffer: string | Uint8Array, opener = 'Open project') => {
    const chooser = page.waitForEvent('filechooser')
    await button(opener).click()
    await (await chooser).setFiles({ name, mimeType: 'application/octet-stream', buffer: Buffer.from(buffer) })
  }
  const open = async (name: string, buffer: string | Uint8Array) => {
    await choose(name, buffer)
    await press('Replace')
  }
  const canvas = async (index: number) => {
    const { w, h, text } = await page.evaluate((i) => {
      const c = document.querySelectorAll<HTMLCanvasElement>('.sheet canvas')[i]
      if (!c) throw Error('no canvas ' + i)
      const ctx = c.getContext('2d')
      if (!ctx) throw Error('no 2d context')
      const { data } = ctx.getImageData(0, 0, c.width, c.height)
      let text = ''
      for (let n = 0; n < data.length; n += 32768)
        text += String.fromCharCode(...data.subarray(n, n + 32768))
      return { w: c.width, h: c.height, text: btoa(text) }
    }, index)
    const data = Buffer.from(text, 'base64')
    return { w, h, data, at: (x: number, y: number) => [...data.subarray((y * w + x) * 4, (y * w + x) * 4 + 4)] }
  }
  const settings = async () => ({
    width: await value('Width'),
    height: await value('Height'),
    ppi: await value('Resolution'),
    lpi: await value('Frequency'),
    angle: await value('Angle'),
    tolerance: await value('Tolerance'),
    reduction: await value('Coverage reduction'),
    black: await button('Black').getAttribute('aria-pressed'),
    glow: await toggle('Glow & neon').getAttribute('aria-checked'),
    fine: await toggle('Fine detail').getAttribute('aria-checked'),
    smooth: await page.getByLabel('Smooth edges').isChecked(),
  })
  const raster = (width: number, height: number, color: (x: number, y: number) => ArrayLike<number>) => {
    const p = new PNG({ width, height })
    for (let y = 0; y < height; y++)
      for (let x = 0; x < width; x++) p.data.set(color(x, y), (y * width + x) * 4)
    return PNG.sync.write(p)
  }
  const density = [0, 0, 0x2e, 0x23, 0, 0, 0x2e, 0x23, 1] // 11,811 px/m
  const tagged = (png: Uint8Array) => insertChunk(png, 'pHYs', density)
  const sha = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest()
  // An independent reading of the project container.
  const unpack = (file: Buffer) => {
    assert.equal(file.toString('latin1', 0, 6), 'MDTF1\n')
    assert.deepEqual(file.subarray(-32), sha(file.subarray(0, -32)))
    const n = file.readUInt32BE(6)
    return {
      n,
      meta: JSON.parse(file.toString('utf8', 10, 10 + n)) as Meta,
      source: file.subarray(10 + n, -32),
    }
  }
  mkdirSync('test-results', { recursive: true })
  const summit = readFileSync('src/summit.svg')

  // 1. Edit, undo, redo, branch after an undo, save, close the tab and reopen.
  await tab()
  assert.equal(await status(), 'Local file')
  await set('Width', 254)
  await press('Black')
  await slide('Tolerance', 10)
  await press('Undo')
  await press('Undo')
  await press('Redo')
  assert.equal(await value('Tolerance'), '18')
  await set('Angle', 30) // Branch. The tolerance edit is gone.
  assert(await button('Redo').isDisabled())
  await toggle('Glow & neon').click()
  await set('Frequency', 40)
  await press('Undo') // Leave one redo step in the file.
  assert.equal(await status(), 'Unsaved changes')
  const edited = await settings(),
    pixels = await canvas(1),
    project = await save()
  assert.equal(project.name, 'Summit Trail Club.mdtf')
  assert.equal(await status(), 'Project download requested')
  const { meta, source, n } = unpack(project.bytes)
  assert.equal(Buffer.compare(source, summit), 0)
  assert.equal(meta.name, 'Summit Trail Club.svg')
  assert.deepEqual(
    meta.snapshots.map((s) => [s.width, s.black, s.tolerance, s.angle, s.glow, s.lpi]),
    [
      [280, false, 18, 22, false, 35],
      [254, false, 18, 22, false, 35],
      [254, true, 18, 22, false, 35],
      [254, true, 18, 30, false, 35],
      [254, true, 18, 30, true, 35],
      [254, true, 18, 30, true, 40],
    ],
  )
  assert.equal(meta.cursor, 4)
  assert.deepEqual(await close(), []) // Saved, so nothing to confirm.

  await tab()
  assert.equal(await value('Width'), '280') // File mode starts over. The project file is the only copy.
  assert.deepEqual(
    await page.evaluate(async () => [localStorage.length, sessionStorage.length, (await indexedDB.databases()).length]),
    [0, 0, 0],
  )
  await choose(project.name, project.bytes)
  await page.waitForFunction(
    () => document.querySelector<HTMLInputElement>('[aria-label="Width"]')?.value === '254',
  )
  await ready()
  assert.equal(await artwork(), 'Summit Trail Club.svg')
  assert.deepEqual(await settings(), edited)
  assert.deepEqual([edited.width, edited.height, edited.lpi], ['254', '290.286', '35'])
  const again = await canvas(1)
  assert.deepEqual([again.w, again.h], [pixels.w, pixels.h])
  assert.equal(Buffer.compare(again.data, pixels.data), 0)
  assert.equal(await status(), 'Local file') // Nothing to save yet.
  assert.equal(Buffer.compare((await save()).bytes, project.bytes), 0)
  await press('Redo')
  assert.equal(await value('Frequency'), '40')
  assert(await button('Redo').isDisabled())
  for (let i = 0; i < 5; i++) await press('Undo')
  assert(await button('Undo').isDisabled())
  assert.equal(await value('Width'), '280')
  await press('Redo')
  await set('Width', 200) // Branching still works after recovery.
  assert(await button('Redo').isDisabled())
  assert.deepEqual(unpack((await save()).bytes).meta.snapshots.map((s) => s.width), [280, 254, 200])
  pass('project keeps source bytes, dimensions, settings, pixels, undo cursor and redo branch in a new tab')

  // 2. File mode never claims an autosave. A reopened project is clean until it is edited.
  await open(project.name, project.bytes)
  assert.equal(await status(), 'Local file')
  assert.deepEqual(await close(), [])
  await tab()
  assert.match((await page.locator('.local').getAttribute('title')) ?? '', /File mode · download a project/)
  await set('Width', 111)
  assert.equal(await status(), 'Unsaved changes')
  await page.waitForTimeout(800) // Longer than the hosted autosave delay.
  assert.equal(await status(), 'Unsaved changes')
  assert.deepEqual(await close(), ['beforeunload'])
  await tab()
  assert.equal(await value('Width'), '280')
  pass('file mode warns before closing unsaved edits, restores nothing and never reports a local save')

  // 3. Keyboard save commits the number being typed instead of saving the web page.
  await page.evaluate(() =>
    addEventListener('keydown', (e) => ((window as KeyLog).handled = e.defaultPrevented)),
  )
  await field('Width').fill('254')
  const typed = await downloaded(() => page.keyboard.press('Meta+s'))
  assert.equal(latest(unpack(typed.bytes).meta).width, 254)
  await ready()
  await page.getByLabel('Smooth edges').uncheck()
  await page.keyboard.press('Meta+z')
  await ready()
  assert(await page.getByLabel('Smooth edges').isChecked())
  await page.keyboard.press('Meta+e')
  await button('Download PNG').waitFor()
  await page.keyboard.press('Meta+s')
  assert(await page.evaluate(() => (window as KeyLog).handled))
  await button('Cancel').click()
  assert.equal(downloads.length, 1)
  pass('⌘S saves the project with the value being typed, ⌘Z works after a checkbox')

  // 4. Damaged projects are refused. The current design, history and pixels stay.
  const flip = (i: number) => {
    const copy = Buffer.from(project.bytes)
    copy[i < 0 ? copy.length + i : i] ^= 1
    return copy
  }
  // Valid checksum around invalid metadata.
  const sealed = (metadata: string) => {
    const json = Buffer.from(metadata),
      head = Buffer.from('MDTF1\n\0\0\0\0')
    head.writeUInt32BE(json.length, 6)
    const body = Buffer.concat([head, json, source])
    return Buffer.concat([body, sha(body)])
  }
  const kept = await settings(),
    shown = await canvas(1)
  const invalid = 'Invalid or unsupported project.',
    damaged = 'Project checksum failed.'
  const broken: [label: string, data: Uint8Array, text: string][] = [
    ['first byte', flip(0), invalid],
    ['version', flip(4), invalid],
    ['empty', Buffer.alloc(0), invalid],
    ['cut in the header', project.bytes.subarray(0, 40), invalid],
    ['metadata length', flip(8), damaged],
    ['settings', flip(40), damaged],
    ['artwork', flip(10 + n + 500), damaged],
    ['checksum', flip(-1), damaged],
    ['cut in the artwork', project.bytes.subarray(0, 5000), damaged],
    ['not JSON', sealed('{'), invalid],
    ['setting out of range', sealed(JSON.stringify({ ...meta, snapshots: [{ ...meta.snapshots[0], lpi: 999 }], cursor: 0 })), invalid], // prettier-ignore
    ['cursor out of range', sealed(JSON.stringify({ ...meta, cursor: 6 })), invalid],
    ['missing name', sealed(JSON.stringify({ ...meta, name: 3 })), invalid],
  ]
  for (const [label, data, text] of broken) {
    await choose('copy.mdtf', data)
    await page.locator('.toast', { hasText: text }).waitFor()
    assert.equal(await modal().isVisible(), false, label)
    assert.equal(await artwork(), 'Summit Trail Club.svg', label)
    assert.deepEqual(await settings(), kept, label)
    await button('Dismiss').click()
  }
  assert.equal(Buffer.compare((await canvas(1)).data, shown.data), 0)
  await button('EN').click()
  await choose('copy.mdtf', flip(-1), 'Abrir proyecto')
  await page.locator('.toast', { hasText: 'El proyecto no supera la verificación.' }).waitFor()
  await button('ES').click()
  await press('Undo')
  assert.equal(await value('Width'), '280')
  await press('Redo')
  assert.equal(await value('Width'), '254')
  await choose(project.name, project.bytes)
  await button('Cancel').click()
  assert.deepEqual(await settings(), kept)
  await open(project.name, project.bytes) // The intact copy opens right after the refusals.
  assert.deepEqual(await settings(), edited)
  pass('13 damaged or invalid projects are refused with a project message and the design intact')

  // 5. Warnings in preflight and in the export review.
  const warnings = async () => {
    await button('Preflight').click()
    const list = await page.locator('aside .alert span').allTextContents()
    assert.equal(await page.locator('nav .count').textContent(), String(list.length))
    await button('Export PNG').click()
    assert.deepEqual(await page.locator('dialog .alert span').allTextContents(), list)
    await button('Cancel').click()
    await button('Prepare').click()
    return list.map((text) => text.trim())
  }
  const inferred = 'Confirm print width. Source size was inferred.',
    low = 'Source resolution below 300 ppi. Enlarging cannot recover detail.',
    partial = 'Check partial opacity and screened gaps with your supplier.',
    opaque = 'No clear pixels detected. Check the background.',
    nothing = 'No ink left'
  const red = (a: number) => (x: number) => [200, 30, 60, x < 30 ? 0 : a]
  await open('clean.png', tagged(raster(300, 150, red(255))))
  assert.equal(await value('Width'), '25.4')
  assert.deepEqual(await warnings(), [])
  await set('Width', 25.5)
  assert.deepEqual(await warnings(), [low, partial]) // Enlarging also softens the edge.
  await button('Preflight').click()
  await page.locator('.protect', { hasText: 'Source' }).getByText('299 ppi').waitFor()
  await button('Prepare').click()
  const untagged = raster(300, 150, red(255))
  await open('untagged.png', untagged)
  assert.deepEqual(await warnings(), [inferred])
  await open('soft.png', tagged(raster(300, 150, red(128))))
  assert.deepEqual(await warnings(), [partial])
  await open('opaque.png', tagged(raster(300, 150, () => [200, 30, 60, 255])))
  assert.deepEqual(await warnings(), [opaque])
  pass('source resolution, inferred size, partial opacity and opaque background warnings appear only when due')

  await open('white.png', tagged(raster(300, 150, (x) => [255, 255, 255, x < 30 ? 0 : 255])))
  await press('White')
  assert.deepEqual(await warnings(), [nothing])
  await button('Export PNG').click()
  assert(await button('Download PNG').isDisabled()) // Exact preview already shows nothing to print.
  await button('Cancel').click()
  await press('White')
  assert.deepEqual(await warnings(), [])
  assert.equal(PNG.sync.read((await exportPNG()).bytes).width, 300)
  // A reduced draft cannot prove the final file is empty. The full render decides.
  await open('white.svg', '<svg xmlns="http://www.w3.org/2000/svg" width="200mm" height="100mm"><rect width="50%" height="100%" fill="#fff"/></svg>') // prettier-ignore
  await press('White')
  assert.deepEqual(await warnings(), [nothing])
  const requested = downloads.length
  await button('Export PNG').click()
  await button('Download PNG').click()
  await page.locator('.toast', { hasText: 'No artwork remains.' }).waitFor()
  assert.equal(await modal().isVisible(), false)
  assert.equal(downloads.length, requested)
  pass('empty artwork is flagged, never downloaded, and exports again once corrected')

  // 6. Reject 150 LPI at 300 ppi, keep it recoverable through a saved project.
  await open(project.name, project.bytes)
  await type('Frequency', 150)
  const blocked = page.locator('.canvasError', { hasText: 'At least 3 samples per cell are required.' })
  await blocked.waitFor()
  assert(await button('Export PNG').isDisabled())
  assert(await page.locator('.output').isDisabled())
  await page.keyboard.press('Meta+e')
  assert.equal(await modal().isVisible(), false)
  await button('Preflight').click()
  await page.locator('aside .alert.red', { hasText: 'Increase resolution or lower LPI.' }).waitFor()
  await button('Prepare').click()
  const unfinished = await save()
  await choose(unfinished.name, unfinished.bytes)
  await button('Replace').click()
  await modal().waitFor({ state: 'hidden' })
  await blocked.waitFor()
  assert(await button('Export PNG').isDisabled())
  await set('Frequency', 100) // Exactly three samples.
  await type('Frequency', 101)
  await blocked.waitFor()
  await press('Undo')
  assert.equal(await value('Frequency'), '100')
  await button('Undo').click() // Back to 150, still refused.
  await blocked.waitFor()
  await press('Undo')
  assert.deepEqual(await settings(), edited)
  pass('150 LPI at 300 ppi blocks export before and after reopening, 100 LPI is accepted, undo recovers')

  // 7. Final file. Summit sample, 254 mm, 300 ppi.
  await close()
  await tab()
  await set('Width', 254)
  const start = downloads.length
  for (const cancel of [() => button('Cancel').click(), () => page.keyboard.press('Escape')]) {
    await button('Export PNG').click()
    await button('Download PNG').click()
    await button('Processing…').waitFor()
    await cancel()
    await modal().waitFor({ state: 'hidden' })
    await page.waitForTimeout(2500) // Longer than a full export here.
    assert.equal(downloads.length, start)
    assert(await button('Export PNG').isEnabled())
  }
  await page.screenshot({ path: 'test-results/issue-3-editor.png' })
  const final = await exportPNG()
  assert.equal(final.name, 'Summit Trail Club_254mm_300ppi.png')
  assert.equal(downloads.length, start + 1)
  writeFileSync('test-results/issue-3-summit-254mm.png', final.bytes) // For external decoders.
  pass('export cancels with the button and Escape without a download, then succeeds on retry')

  const chunks: [id: string, data: Buffer][] = []
  for (let i = 8; i < final.bytes.length; i += 12 + final.bytes.readUInt32BE(i))
    chunks.push([final.bytes.toString('latin1', i + 4, i + 8), final.bytes.subarray(i + 8, i + 8 + final.bytes.readUInt32BE(i))]) // prettier-ignore
  assert.deepEqual(chunks.map(([id]) => id), ['IHDR', 'sRGB', 'pHYs', 'IDAT', 'IEND'])
  const [ihdr, srgb, phys] = chunks.map(([, data]) => data)
  assert(ihdr && srgb && phys, 'the export must carry IHDR, sRGB and pHYs')
  assert.deepEqual([ihdr.readUInt32BE(0), ihdr.readUInt32BE(4), ...ihdr.subarray(8)], [3000, 3429, 8, 6, 0, 0, 0])
  assert.deepEqual([...srgb], [0])
  assert.deepEqual([phys.readUInt32BE(0), phys.readUInt32BE(4), phys[8]], [11811, 11811, 1])
  const decoded = PNG.sync.read(final.bytes, { checkCRC: true })
  pass('254 mm at 300 ppi decodes to 3,000 × 3,429 px, RGBA8, sRGB, 11,811 px/m on both axes')

  await press('Exact preview')
  const exact = await canvas(1)
  assert.deepEqual([exact.w, exact.h], [3000, 3429])
  // A canvas stores premultiplied color. Pass the decoded file through one before comparing.
  const differing = (image: PNGImage) =>
    page.evaluate(
      async ([encoded, w, h]: [string, number, number]) => {
        const rgba = Uint8ClampedArray.from(atob(encoded), (c) => c.charCodeAt(0))
        const c = new OffscreenCanvas(w, h).getContext('2d')
        if (!c) throw Error('no offscreen context')
        c.putImageData(new ImageData(rgba, w, h), 0, 0)
        const onscreen = document
          .querySelectorAll<HTMLCanvasElement>('.sheet canvas')[1]
          ?.getContext('2d')
        if (!onscreen) throw Error('no processed canvas')
        const file = c.getImageData(0, 0, w, h).data,
          shown = onscreen.getImageData(0, 0, w, h).data
        let count = Math.abs(file.length - shown.length)
        for (let i = 0; i < file.length; i++) if (file[i] !== shown[i]) count++
        return count
      },
      [image.data.toString('base64'), image.width, image.height] as [string, number, number],
    )
  assert.equal(await differing(decoded), 0)
  let alphaDiff = 0,
    clear = 0,
    soft = 0
  for (let i = 3; i < decoded.data.length; i += 4) {
    if (decoded.data[i] !== exact.data[i]) alphaDiff++
    if (!decoded.data[i]) clear++
    else if (decoded.data[i] < 255) soft++
  }
  assert.equal(alphaDiff, 0)
  assert(clear > 1e6 && soft > 1e5)
  for (const [x, y] of [[0, 0], [2999, 0], [0, 3428], [2999, 3428]]) // prettier-ignore
    assert.equal(decoded.data[(y * 3000 + x) * 4 + 3], 0)
  pass(`PNG equals the exact preview on every channel · ${clear} clear and ${soft} partial pixels`)

  // Background, comparison divider, rulers, zoom and pan belong to the editor only.
  for (const [swatch, view] of [['Transparent', 'Original'], ['Paper', 'Split'], ['Ink', 'Processed']]) { // prettier-ignore
    await button(swatch).click()
    await button(view).click()
    await button('Zoom in').click()
    await page.screenshot({ path: `test-results/issue-3-${swatch}-${view}.png` })
    assert.equal(Buffer.compare((await exportPNG()).bytes, final.bytes), 0, swatch + ' ' + view)
  }
  pass('every swatch and view exports the same bytes, without guides or background')

  // Four different corners would expose any mirror or rotation.
  const corners = '<svg xmlns="http://www.w3.org/2000/svg" width="40mm" height="20mm" viewBox="0 0 40 20"><path fill="#f00" d="M0 0h10v5H0z"/><path fill="#0f0" d="M30 0h10v5H30z"/><path fill="#00f" d="M0 15h10v5H0z"/></svg>' // prettier-ignore
  await open('corners.svg', corners)
  const oriented = PNG.sync.read((await exportPNG()).bytes)
  const at = (x: number, y: number) => [...oriented.data.subarray((y * oriented.width + x) * 4, (y * oriented.width + x) * 4 + 4)]
  assert.deepEqual([oriented.width, oriented.height], [472, 236])
  assert.deepEqual(
    [at(5, 5), at(466, 5), at(5, 230), at(466, 230)],
    [[255, 0, 0, 255], [0, 255, 0, 255], [0, 0, 255, 255], [0, 0, 0, 0]], // prettier-ignore
  )
  assert.equal(await differing(oriented), 0)
  pass('exported corners match the source, unmirrored and unrotated')

  // Issue #20. A guessed size is settled by entering another width or by confirming it.
  await open('untagged.png', untagged)
  await set('Width', 20)
  assert(!(await warnings()).includes(inferred))
  await press('Undo')
  assert.deepEqual(await warnings(), [inferred])
  const guess = await save()
  assert(!('confirmed' in unpack(guess.bytes).meta)) // Files without a confirmation keep their format.
  await open(guess.name, guess.bytes)
  assert.deepEqual(await warnings(), [inferred])
  assert.equal(await status(), 'Local file')
  await button('EN').click()
  await button('Exportar PNG').click()
  await page.screenshot({ path: 'test-results/issue-20-review.png' })
  await modal().getByRole('button', { name: 'Confirmar tamaño' }).focus()
  await page.keyboard.press('Enter')
  assert.equal(await page.locator('dialog .alert').count(), 0)
  const accepted = await downloaded(() => button('Descargar PNG').click()) // The open review stays valid.
  assert.equal(PNG.sync.read(accepted.bytes).width, 300)
  await button('ES').click()
  assert.deepEqual(await warnings(), [])
  assert.equal(await status(), 'Unsaved changes')
  await set('Width', 20)
  await press('Undo')
  assert.deepEqual(await warnings(), []) // Confirmed stays confirmed.
  const confirmed = await save()
  await open(confirmed.name, confirmed.bytes)
  assert.deepEqual(await warnings(), [])
  await open('untagged.png', untagged)
  await button('Preflight').click()
  await page.screenshot({ path: 'test-results/issue-20-preflight.png' })
  await button('Confirm size').click()
  assert.deepEqual(await warnings(), [])
  pass('an inferred size is settled by a new width or a confirmation that survives saving and reopening')

  // Issue #19. The imported width outlives the 100 steps of history.
  await close()
  await tab()
  for (let i = 0; i < 120; i++) await type('Width', 100 + i)
  await ready()
  const long = await save()
  assert.equal(unpack(long.bytes).meta.snapshots.length, 100)
  await press('Reset settings')
  assert.equal(await value('Width'), '280')
  await open(long.name, long.bytes)
  assert.equal(await value('Width'), '219')
  await press('Reset settings')
  assert.equal(await value('Width'), '280')
  await press('Undo')
  assert.equal(await value('Width'), '219')
  pass('reset restores the imported width after 120 edits, also after reopening, and can be undone')

  // 8. A PNG project with a stored density and an accented name.
  const photo = tagged(raster(60, 30, (x, y) => [x * 4, y * 8, 90, (x * y) % 256]))
  await open('diseño ñ.png', photo)
  await set('Width', 12)
  const png = await save()
  assert.equal(png.name, 'diseño ñ.mdtf')
  assert.equal(Buffer.compare(unpack(png.bytes).source, photo), 0)
  await close()
  await tab()
  await choose(png.name, png.bytes)
  await page.waitForFunction(
    () => document.querySelector<HTMLInputElement>('[aria-label="Width"]')?.value === '12',
  )
  await ready()
  assert.equal(await artwork(), 'diseño ñ.png')
  await press('Undo')
  assert.equal(await value('Width'), '5.08')
  const reopened = await canvas(0)
  assert.deepEqual([reopened.w, reopened.h], [60, 30])
  assert.equal(reopened.at(59, 29)[3], (59 * 29) % 256)
  pass('PNG project keeps its original bytes, physical size and accented name')

  // 9. Issue #25. An SVG without a print size asks for the document resolution.
  const page25 = (size: string) =>
    `<svg xmlns="http://www.w3.org/2000/svg" ${size}><path d="M0 0h200v200z" fill="#f00010"/></svg>`
  const resolution = () => field('Document resolution')
  const use = () => button('Use this size')
  const fresh = async (size: string) => {
    await open('page.svg', page25(size))
    assert.equal(await resolution().inputValue(), '0')
    assert(await use().isDisabled())
  }
  const square = 'width="100%" height="100%" viewBox="0 0 284 284"'
  await fresh(square)
  assert.equal(await value('Width'), '280')
  await resolution().selectOption('72')
  await page.locator('.sizing', { hasText: '100.189 × 100.189 mm' }).waitFor() // Visible before accepting.
  assert.equal(await value('Width'), '280')
  await page.screenshot({ path: 'test-results/issue-25-resolution.png' })
  await press('Use this size')
  assert.equal(await value('Width'), '100.189')
  assert.equal(await resolution().count(), 0)
  assert(!(await warnings()).includes(inferred))
  const sized = await save()
  assert.equal(unpack(sized.bytes).source.toString(), page25(square))
  await open(sized.name, sized.bytes)
  assert.equal(await value('Width'), '100.189')
  assert.equal(await resolution().count(), 0)
  await press('Undo')
  assert.equal(await value('Width'), '280')
  await resolution().waitFor()
  assert((await warnings()).includes(inferred))

  await fresh('width="284px" height="284px"')
  await resolution().selectOption('72')
  await press('Use this size')
  assert.equal(await value('Width'), '100.189')
  await fresh('width="100%" height="100%" viewBox="0 0 2481 3508"')
  await resolution().selectOption('300')
  await press('Use this size')
  assert.deepEqual([await value('Width'), await value('Height')], ['210.058', '297.011'])

  // Another value, by keyboard and in Spanish. A width over 2,000 mm cannot be used.
  await fresh(square)
  await button('EN').click()
  await field('Resolución del documento').selectOption('-1')
  await field('Otra resolución').fill('1')
  await page.keyboard.press('Enter')
  await page.locator('.sizing', { hasText: 'Revisa los valores' }).waitFor()
  assert(await button('Usar este tamaño').isDisabled())
  await field('Otra resolución').fill('142')
  await page.keyboard.press('Enter')
  await page.screenshot({ path: 'test-results/issue-25-es.png' })
  await button('Usar este tamaño').focus()
  await page.keyboard.press('Enter')
  await ready()
  assert.equal(await value('Ancho'), '50.8')
  await button('ES').click()

  // 96 ppi is the size already assumed for pixels. Accepting it can be undone too, also after reopening.
  await fresh('width="96px" height="96px"')
  assert(await button('Undo').isDisabled())
  await resolution().selectOption('96')
  await use().click()
  const settled = async (yes: boolean) => {
    assert.equal(await value('Width'), '25.4')
    assert.equal(await resolution().count(), yes ? 0 : 1)
    assert.equal((await warnings()).includes(inferred), !yes)
  }
  await settled(true)
  await press('Undo')
  await settled(false)
  await press('Redo')
  await settled(true)
  const same = await save()
  await open(same.name, same.bytes)
  await settled(true)
  await press('Undo')
  await settled(false)
  // Typing the width still works. Files with a size and PNG files never ask.
  await fresh(square)
  await set('Width', 100)
  assert.equal(await resolution().count(), 0)
  await open('mm.svg', page25('width="100mm" height="100mm"'))
  assert.equal(await resolution().count(), 0)
  await open('mixed.svg', page25('width="96px" height="50mm"'))
  assert.equal(await resolution().count(), 0)
  assert.deepEqual([await value('Width'), await value('Height')], ['25.4', '50'])
  assert(!(await warnings()).includes(inferred))
  await open('untagged.png', untagged)
  assert.equal(await resolution().count(), 0)
  pass('an SVG without a print size asks for the document resolution, in both languages and by keyboard')

  assert.deepEqual(outside, [])
  assert.deepEqual(errors, [])
  pass('no outside request or console error · Chromium ' + browser.version())
} finally {
  await browser.close()
}
