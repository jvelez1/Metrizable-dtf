// Issue #2 acceptance in a real Chromium: import, measurements, knockout and screening.
// Opens the offline bundle from disk. Run after `npm run build`. Set CHROMIUM_PATH to use an installed browser.
import { chromium } from 'playwright'
import { mkdirSync, readFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'
import { resolve } from 'node:path'
import { insertChunk as chunk } from './png-fixture.mjs'
import { PNG } from 'pngjs'
import assert from 'node:assert/strict'

const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH })
const pass = (text: string) => console.log('PASS', text)
try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, offline: true })
  page.setDefaultTimeout(30000)
  const errors: string[] = [],
    outside: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()))
  page.on('request', (r) => {
    if (!/^(file|blob|data):/.test(r.url())) outside.push(r.url())
  })
  await page.goto(pathToFileURL(resolve('dist/index.html')).href)
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  const toggle = (name: string) => page.getByRole('switch', { name, exact: true })
  const ready = async () => {
    await page.waitForTimeout(30)
    await page.waitForFunction(
      () => !document.querySelector('footer .spin') && document.querySelector('header .primary:enabled'),
    )
  }
  const set = async (label: string, value: string | number) => {
    const field = page.getByLabel(label, { exact: true })
    await field.fill(String(value))
    await field.press('Enter')
    await ready()
  }
  const slide = async (label: string, value: string | number) => {
    await page.getByLabel(label, { exact: true }).fill(String(value))
    await ready()
  }
  const value = (label: string) => page.getByLabel(label, { exact: true }).inputValue()
  const artwork = () => page.locator('.filename strong').textContent()
  // Read a canvas through the browser. 0 is the original, 1 the processed result.
  const canvas = async (index: number) => {
    const { w, h, hex } = await page.evaluate((i) => {
      const c = document.querySelectorAll('canvas')[i]
      if (!c) throw Error('no canvas ' + i)
      const ctx = c.getContext('2d')
      if (!ctx) throw Error('no 2d context')
      const { data } = ctx.getImageData(0, 0, c.width, c.height)
      let text = ''
      for (let n = 0; n < data.length; n += 32768)
        text += String.fromCharCode(...data.subarray(n, n + 32768))
      return { w: c.width, h: c.height, hex: btoa(text) }
    }, index)
    const data = Buffer.from(hex, 'base64')
    return { w, h, data, at: (x: number, y: number) => [...data.subarray((y * w + x) * 4, (y * w + x) * 4 + 4)] }
  }
  type Bytes = string | Uint8Array | number[]
  const choose = (name: string, buffer: Bytes) =>
    page
      .locator('input[accept=".png,.svg"]')
      .setInputFiles({ name, mimeType: 'application/octet-stream', buffer: bytes(buffer) })
  const drop = async (name: string, buffer: Bytes) => {
    const transfer = await page.evaluateHandle(
      ([n, b]: string[]) => {
        const t = new DataTransfer()
        t.items.add(new File([Uint8Array.from(atob(b!), (c) => c.charCodeAt(0))], n!))
        return t
      },
      [name, bytes(buffer).toString('base64')],
    )
    await page.dispatchEvent('.stage', 'drop', { dataTransfer: transfer })
  }
  const replace = async () => {
    await button('Replace').click()
    await ready()
  }
  const open = async (name: string, buffer: Bytes) => {
    await choose(name, buffer)
    await replace()
    assert.equal(await artwork(), name)
  }
  const raster = (width: number, height: number, color: (x: number, y: number) => ArrayLike<number>) => {
    const p = new PNG({ width, height })
    for (let y = 0; y < height; y++)
      for (let x = 0; x < width; x++) p.data.set(color(x, y), (y * width + x) * 4)
    return PNG.sync.write(p)
  }
  const bytes = (data: Bytes) => (typeof data === 'string' ? Buffer.from(data) : Buffer.from(data))
  const svg = (attrs: string, content: string) =>
    `<svg xmlns="http://www.w3.org/2000/svg" ${attrs}>${content}</svg>`
  const density = [0, 0, 0x2e, 0x23, 0, 0, 0x2e, 0x23, 1] // 11,811 px/m
  mkdirSync('test-results', { recursive: true })
  await ready()

  // 1. Import by picker and drop. Margins, offset viewBox, replacement prompt.
  const margins = chunk(
    raster(300, 150, (x, y) =>
      x >= 50 && x < 250 && y >= 25 && y < 125 ? [220, 30, 60, 255] : [0, 0, 0, 0],
    ),
    'pHYs',
    density,
  )
  await choose('margins.png', margins) // The untouched sample is replaced without a prompt.
  await page.waitForFunction(
    () => document.querySelector('.filename strong')?.textContent === 'margins.png',
  )
  await ready()
  assert.equal(await value('Width'), '25.4')
  assert.equal(await value('Height'), '12.7')
  let image = await canvas(0)
  assert.deepEqual([image.w, image.h], [300, 150])
  assert.deepEqual(
    [image.at(49, 75), image.at(50, 75), image.at(249, 75), image.at(250, 75)].map((p) => p[3]),
    [0, 255, 255, 0],
  )
  pass('picker PNG keeps transparent margins and 11,811 px/m density gives 25.4 × 12.7 mm')

  await set('Width', 30)
  const offset = svg(
    'width="10in" height="5in" viewBox="100 -50 200 100"',
    '<rect x="100" y="-50" width="100" height="50" fill="#1e90ff"/><circle cx="250" cy="25" r="20" fill="#f00010"/>',
  )
  await drop('offset.svg', offset)
  await button('Cancel').click()
  assert.equal(await artwork(), 'margins.png')
  assert.equal(await value('Width'), '30')
  await drop('offset.svg', offset)
  await replace()
  assert.equal(await artwork(), 'offset.svg')
  pass('dropped SVG asks before replacing an edited design and Cancel keeps it')

  assert.equal(await value('Width'), '254')
  assert.equal(await value('Height'), '127')
  assert.match((await page.locator('footer').textContent()) ?? '', /3,000 × 1,500 px/)
  await button('Exact preview').click()
  await ready()
  image = await canvas(0)
  assert.deepEqual([image.w, image.h], [3000, 1500])
  assert.deepEqual(image.at(10, 10), [30, 144, 255, 255]) // viewBox origin maps to the top left
  assert.deepEqual(image.at(1490, 740), [30, 144, 255, 255])
  assert.equal(image.at(1510, 740)[3], 0)
  assert.deepEqual(image.at(2250, 1125), [240, 0, 16, 255])
  await button('Preflight').click()
  assert.equal(await page.getByText('Source size was inferred').count(), 0)
  await button('Prepare').click()
  await set('Height', 63.5)
  assert.equal(await value('Width'), '127')
  await set('Width', 254)
  pass('offset viewBox is aligned, 254 mm at 300 ppi gives 3,000 px, dimensions stay linked')

  // 2. Rejections leave the edited design and settings alone and fetch nothing.
  const before = (await canvas(1)).data
  const refused: [name: string, data: Bytes, text: string][] = [
    ['script.svg', svg('viewBox="0 0 1 1"', '<script>fetch("https://example.test/")</script>'), 'blocked'],
    ['link.svg', svg('viewBox="0 0 1 1"', '<rect fill="url(https://example.test/a)"/>'), 'blocked'],
    ['set.svg', svg('viewBox="0 0 1 1"', '<rect style="fill:image-set(\'//example.test/a\' 1x)"/>'), 'blocked'],
    ['image.svg', svg('viewBox="0 0 1 1"', '<image href="https://example.test/a.png"/>'), 'Unsupported'],
    ['photo.jpg', [0xff, 0xd8, 0xff, 0xe0, 0, 16], 'Unsupported'],
    ['big.png', raster(6401, 6250, () => [1, 2, 3, 255]), '40 MP'],
    ['wide.png', raster(16385, 200, () => [1, 2, 3, 255]), '40 MP'],
    ['long.svg', svg('width="1mm" height="101mm"', '<rect/>'), '40 MP'],
  ]
  for (const [name, data, text] of refused) {
    await choose(name, data)
    await page.locator('.toast', { hasText: text }).waitFor()
    assert.equal(await artwork(), 'offset.svg', name)
    assert.equal(await value('Width'), '254', name)
    await button('Dismiss').click()
  }
  assert.equal(Buffer.compare(before, (await canvas(1)).data), 0)
  assert.deepEqual(outside, [])
  pass('unsafe, linked, oversized and wrong-type files are refused with the design intact and no request')

  // Issue #15. Trigger a real resvg error only after the valid file has passed inspection.
  await page.evaluate(() => {
    const post = Worker.prototype.postMessage
    Worker.prototype.postMessage = function (task, ...rest) {
      if (task?.source?.name === 'failed-render.svg') {
        Worker.prototype.postMessage = post
        task = { ...task, normalized: '<svg' }
      }
      return post.call(this, task, ...(rest as [StructuredSerializeOptions?]))
    }
  })
  await choose('failed-render.svg', offset)
  await page.locator('.toast', { hasText: 'Could not render' }).waitFor()
  assert.equal(await artwork(), 'offset.svg')
  assert.equal(await value('Width'), '254')
  await button('Dismiss').click()
  assert.equal(Buffer.compare(before, (await canvas(1)).data), 0)
  assert.equal(await page.locator('dialog').isVisible(), false)
  await button('Undo').click()
  await ready()
  assert.equal(await value('Width'), '127')
  await button('Redo').click()
  await ready()
  assert.equal(await value('Width'), '254')
  pass('a failed SVG render preserves the artwork, settings, pixels and undo/redo history')

  const broken = raster(20, 20, () => [0, 0, 0, 255])
  broken[24] = 0 // Invalid bit depth. The metadata inspector still sees dimensions and IEND.
  await choose('broken.png', broken)
  await page.locator('.toast', { hasText: 'Unable to read this PNG.' }).waitFor()
  await button('Dismiss').click()
  await button('EN').click()
  await choose('broken.png', broken)
  await page.locator('.toast', { hasText: 'No se puede leer este PNG.' }).waitFor()
  await button('Cerrar').click()
  await button('ES').click()
  assert.equal(await artwork(), 'offset.svg')
  assert.equal(await value('Width'), '254')
  pass('PNG decode failure is reported in English and Spanish without replacing the design')

  await page.getByLabel('Width', { exact: true }).fill('1500')
  await page.getByLabel('Width', { exact: true }).press('Enter')
  await page.locator('.canvasError', { hasText: '40 MP' }).waitFor()
  assert(await button('Export PNG').isDisabled())
  await set('Width', 254)
  const large = chunk(
    raster(2000, 2000, () => [20, 160, 60, 255]),
    'pHYs',
    [0, 0, 0x0b, 0x13, 0, 0, 0x0b, 0x13, 1], // 2,835 px/m ≈ 72 ppi
  )
  await choose('large.png', large)
  await button('Replace').click()
  await page.locator('.canvasError', { hasText: '40 MP' }).waitFor()
  assert.equal(await artwork(), 'large.png')
  assert.equal(await value('Width'), '705.467')
  assert(await button('Export PNG').isDisabled())
  assert.deepEqual(
    await page.locator('.sheet canvas').evaluateAll((cs: HTMLCanvasElement[]) => cs.map((c) => c.width)),
    [0, 0],
  )
  await set('Width', 25.4)
  image = await canvas(0)
  assert.deepEqual([image.w, image.h], [300, 300])
  assert.deepEqual(image.at(150, 150), [20, 160, 60, 255])
  pass('72 ppi import clears both old canvases, keeps physical width and recovers in place')

  await open('limit.png', raster(6400, 6250, () => [1, 2, 3, 255]))
  assert.match((await page.locator('footer').textContent()) ?? '', /6,400 × 6,250 px/)
  await button('Preflight').click()
  await page.getByText('Source size was inferred').waitFor()
  await button('Prepare').click()
  pass('output over the limit blocks export, recovers on resize, and exactly 40 MP is accepted')

  // 3. Orientation metadata and prefixed SVG roots.
  const exif = Buffer.from('4d4d002a000000080001011200030000000100060000', 'hex')
  const turned = raster(60, 30, (x) => (x < 30 ? [255, 0, 0, 255] : [0, 0, 255, 255]))
  await open('turned.png', chunk(turned, 'eXIf', exif))
  image = await canvas(0)
  assert.deepEqual([image.w, image.h], [30, 60])
  assert.deepEqual([image.at(15, 5), image.at(15, 55)], [[255, 0, 0, 255], [0, 0, 255, 255]])
  await open('turned-end.png', chunk(turned, 'eXIf', exif, turned.length - 12))
  image = await canvas(0)
  assert.deepEqual([image.w, image.h], [60, 30])
  await open(
    'prefixed.svg',
    '<s:svg xmlns:s="http://www.w3.org/2000/svg" width="10mm" height="10mm"><s:rect width="100%" height="100%" fill="#0a0"/></s:svg>',
  )
  assert.deepEqual((await canvas(0)).at(50, 50), [0, 170, 0, 255])
  pass('rotated PNG keeps its proportions and a namespace-prefixed SVG renders')

  // Constructs written by Inkscape, Illustrator and Affinity: editor data, DOCTYPE, linked gradient, class colors.
  const dtd = '<!DOCTYPE svg PUBLIC "-//W3C//DTD SVG 1.1//EN" "http://www.w3.org/Graphics/SVG/1.1/DTD/svg11.dtd">'
  await open(
    'editor.svg',
    dtd +
      svg(
        'width="10mm" height="10mm" viewBox="0 0 10 10" xmlns:xlink="http://www.w3.org/1999/xlink" ' +
          'xmlns:sodipodi="http://sodipodi.sourceforge.net/DTD/sodipodi-0.dtd" sodipodi:docname="C:\\a.svg"',
        '<sodipodi:namedview/><style>.st0, .st1{fill:#1e90ff;}.st1{fill:#f00010;}</style>' +
          '<linearGradient id="a"><stop stop-color="#0a0"/></linearGradient><linearGradient id="b" xlink:href="#a"/>' +
          '<rect class="st0" width="5" height="5"/><rect class="st1" x="5" width="5" height="5"/>' +
          '<rect y="5" width="5" height="5" style="fill:url(#b)"/>',
      ),
  )
  image = await canvas(0)
  assert.deepEqual(
    [image.at(20, 20), image.at(90, 20), image.at(20, 90), image.at(90, 90)],
    [[30, 144, 255, 255], [240, 0, 16, 255], [0, 170, 0, 255], [0, 0, 0, 0]], // prettier-ignore
  )
  assert.equal(await value('Width'), '10')
  await choose('entity.svg', '<!DOCTYPE svg [<!ENTITY a "b">]>' + svg('width="1mm" height="1mm"', '<path/>'))
  await page.locator('.toast', { hasText: 'plain SVG' }).waitFor()
  assert.equal(await artwork(), 'editor.svg')
  await button('Dismiss').click()
  // A color the renderer would paint black never replaces the design.
  const refuse = async (css: string, text: string, close: string) => {
    await choose('paint.svg', svg('width="1mm" height="1mm"', `<rect width="1" height="1" style="${css}"/>`))
    await page.locator('.toast', { hasText: text }).waitFor()
    assert.equal(await artwork(), 'editor.svg')
    await button(close).click()
  }
  for (const css of ['fill:var(--brand,red)', 'fill:color(display-p3 1 0 0)', 'opacity:calc(0.5)'])
    await refuse(css, 'cannot be shown exactly', 'Dismiss')
  await button('EN').click()
  await refuse('fill:red!important', 'no se pueden mostrar con exactitud', 'Cerrar')
  await button('ES').click()
  assert.deepEqual(outside, [])
  pass('editor data, DOCTYPE, linked gradients and class colors render correctly and fetch nothing')

  // 4. Knockout. One column per color, the lower half at partial opacity.
  const palette = [[0, 0, 0], [8, 8, 8], [255, 255, 255], [247, 247, 247], [240, 0, 16], [244, 4, 20], [255, 0, 0], [0, 255, 0], [0, 0, 255], [255, 255, 0], [128, 128, 128], [0, 0, 0]] // prettier-ignore
  const alpha = (x: number, y: number) =>
    x === 11 ? 0 : y < 10 ? 255 : [200, 128, 60, 20, 7, 1][y % 6]!
  await open('palette.png', raster(12, 20, (x, y) => [...palette[x]!, alpha(x, y)]))
  // Width stays at one output pixel per source pixel.
  assert.deepEqual([(await canvas(0)).w, (await canvas(0)).h], [12, 20])
  const survivors = async () => {
    const out = await canvas(1)
    return palette.map((_, x) => {
      let full = true,
        none = true
      for (let y = 0; y < 20; y++) {
        const a = out.at(x, y)[3]
        if (y < 10 || alpha(x, y) > 100) full &&= a === alpha(x, y)
        none &&= a === 0
      }
      return none ? '-' : full ? 'K' : '~'
    })
  }
  const knock = async (names: string[], tolerance: number) => {
    for (const n of names) await button(n).click()
    await slide('Tolerance', tolerance)
    const result = (await survivors()).join('')
    for (const n of names) await button(n).click()
    await ready()
    return result
  }
  assert.equal(await knock(['Black'], 0), '-KKKKKKKKKK-')
  assert.equal(await knock(['White'], 0), 'KK-KKKKKKKK-')
  assert.equal(await knock(['Black'], 10), '-~KKKKKKKKK-')
  assert.equal(await knock(['White'], 10), 'KK-~KKKKKKK-')
  await button('Custom').click()
  await page.getByLabel('Color to remove').fill('#f00010')
  await ready()
  await slide('Tolerance', 0)
  assert.equal((await survivors()).join(''), 'KKKK-KKKKKK-')
  await slide('Tolerance', 10)
  assert.equal((await survivors()).join(''), 'KKKK-~~KKKK-')
  pass('black, white and picked RGB knockout at 0 and 10% remove matches and keep saturated colors')

  // 5. Anti-aliased edges. The picked shape must vanish completely at zero tolerance.
  await open(
    'edge.svg',
    svg('width="40mm" height="20mm" viewBox="0 0 40 20"', '<circle cx="10" cy="10" r="8.3" fill="#f00010"/><circle cx="30" cy="10" r="8.3" fill="#1e90ff"/>'), // prettier-ignore
  )
  await button('Pick from artwork').first().click()
  const box = await page.locator('canvas').first().boundingBox()
  assert(box, 'the artwork canvas must be laid out')
  await page.mouse.click(box.x + box.width / 4, box.y + box.height / 2)
  await ready()
  assert.equal(await page.getByLabel('Color to remove').inputValue(), '#f00010')
  await slide('Tolerance', 0)
  image = await canvas(1)
  let left = 0,
    right = 0
  for (let y = 0; y < image.h; y++)
    for (let x = 0; x < image.w; x++) if (image.at(x, y)[3]) x < image.w / 2 ? left++ : right++
  assert.equal(left, 0)
  assert(right > 20000)
  pass('eyedropper color at zero tolerance leaves no anti-aliased outline')

  // 6. Screening on solid, hairlines, soft glow and transparent areas.
  await open(
    'screen.svg',
    svg(
      'width="80mm" height="40mm" viewBox="0 0 80 40"',
      '<radialGradient id="g"><stop offset="0" stop-color="#ff2bd6"/><stop offset="1" stop-color="#ff2bd6" stop-opacity="0"/></radialGradient>' +
        '<rect x="2" y="2" width="30" height="36" fill="#3f6fb5"/><circle cx="60" cy="20" r="18" fill="url(#g)"/>' +
        '<path d="M34 2v36M36 2v36" stroke="#777" stroke-width=".15"/>',
    ),
  )
  await button('Exact preview').click()
  await ready()
  const source = await canvas(0)
  type Frame = Awaited<ReturnType<typeof canvas>>
  type Area = [x0: number, y0: number, x1: number, y1: number]
  const mean = (c: Frame, x0: number, y0: number, x1: number, y1: number) => {
    let sum = 0
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) sum += c.data[(y * c.w + x) * 4 + 3]
    return sum / (x1 - x0) / (y1 - y0) / 2.55
  }
  const solid: Area = [40, 40, 360, 440],
    glow: Area = [485, 20, 940, 455],
    line: Area = [396, 50, 408, 400]
  await toggle('Halftone').click()
  await ready()
  const unscreened = mean(await canvas(1), ...solid)
  assert.equal(unscreened, 100) // Opaque areas show no shape yet, so the editor offers a reduction.
  await button('Use 24%').click()
  await ready()
  assert(Math.abs(mean(await canvas(1), ...solid) - 76) < 1)
  assert.equal(await button('Use 24%').count(), 0)
  await slide('Coverage reduction', 40)
  assert.equal(await value('Frequency'), '35')
  let screened
  for (const smooth of [true, false])
    for (const angle of [0, 22, 45]) {
      await set('Angle', angle)
      await page.getByLabel('Smooth edges').setChecked(smooth)
      await ready()
      screened = await canvas(1)
      const label = `${angle}° smooth ${smooth}`
      assert(Math.abs(mean(screened, ...solid) - 60) < 1, label)
      assert(Math.abs(mean(screened, ...glow) - 0.6 * mean(source, ...glow)) < 1, label)
      let soft = 0
      for (let i = 3; i < screened.data.length; i += 4) {
        if (!source.data[i]) assert.equal(screened.data[i], 0)
        if (screened.data[i] % 255) soft++
      }
      assert.equal(soft > 0, smooth, label)
    }
  pass('35 LPI keeps 60% tone within one point at 0, 22 and 45° with smoothing on and off')
  // The loop ends at 45° with hard edges.
  const shape = (name: string) => page.getByRole('radio', { name, exact: true })
  assert(screened, 'the screened preview must exist')
  const round = Buffer.from(screened.data)
  const seen = [round]
  const newest = () => {
    const last = seen.at(-1)
    assert(last, 'at least one shape was compared')
    return last
  }
  for (const name of ['Square', 'Diamond', 'Rhombus', 'Ellipse', 'Lines', 'Crosshatch']) {
    await shape(name).check()
    await ready()
    const image = await canvas(1)
    assert(Math.abs(mean(image, ...solid) - 60) < 1, name)
    assert(Math.abs(mean(image, ...glow) - 0.6 * mean(source, ...glow)) < 1, name)
    const data = Buffer.from(image.data)
    assert(!seen.some((other) => other.equals(data)), name)
    seen.push(data)
    await page.locator('.stage').screenshot({ path: `test-results/shape-${name}.png` })
  }
  // Arrow keys move through the shapes. At 22° the crosshatch offers its usual angle.
  await shape('Crosshatch').press('ArrowLeft')
  await ready()
  assert(await shape('Lines').isChecked())
  await button('Preflight').click()
  // 60% ink and 40% gap of a 25.4 / 35 mm cell.
  await page.getByText('0.44 mm · 5.1 px').waitFor()
  await page.getByText('0.29 mm · 3.4 px').waitFor()
  await button('Prepare').click()
  await shape('Crosshatch').check()
  await set('Angle', 22)
  await button('Use 45° for a classic crosshatch').click()
  await ready()
  assert.equal(await value('Angle'), '45')
  assert(Buffer.from((await canvas(1)).data).equals(newest()))
  const warning = page.getByText('This shape shifts tones')
  await set('Frequency', 60)
  await button('Preflight').click()
  assert.equal(await warning.count(), 0)
  await button('Prepare').click()
  await set('Angle', 90)
  await button('Preflight').click()
  assert.equal(await warning.count(), 1)
  await button('Prepare').click()
  for (let i = 0; i < 2; i++) await button('Undo').click()
  await ready()
  assert(Buffer.from((await canvas(1)).data).equals(newest()))
  await page.screenshot({ path: 'test-results/shape-inspector.png' })
  await shape('Circle').check()
  await ready()
  assert(Buffer.from((await canvas(1)).data).equals(round))
  pass('six more shapes keep the tone, warn when aligned and coarse, undo, and the circle returns unchanged')
  const thin = mean(screened, ...line)
  await toggle('Fine detail').click()
  await ready()
  assert(mean(await canvas(1), ...line) > thin * 1.4)
  assert(Math.abs(mean(await canvas(1), ...solid) - 60) < 1)
  await page.getByLabel('Smooth edges').check()
  await toggle('Glow & neon').click()
  await ready()
  const kept = await canvas(1)
  assert(mean(kept, ...glow) > 0.75 * mean(source, ...glow))
  pass('fine detail keeps hairlines, glow protection keeps the soft halo, the solid stays screened')

  // 7. Preview swatches and views never touch the pixels.
  for (const swatch of ['Transparent', 'Ink', 'Paper'])
    for (const view of ['Original', 'Split', 'Processed']) {
      await button(swatch).click()
      await button(view).click()
      assert.equal(Buffer.compare((await canvas(1)).data, kept.data), 0)
      assert.equal(Buffer.compare((await canvas(0)).data, source.data), 0)
      await page.locator('.stage').screenshot({ path: `test-results/issue-2-${swatch}-${view}.png` })
    }
  await page.getByLabel('Custom background').fill('#1e5aa8')
  for (const layer of ['.sheet', '.back'])
    assert.equal(
      await page.locator(layer).evaluate((el) => getComputedStyle(el).backgroundColor),
      'rgb(30, 90, 168)',
    )
  assert.equal(Buffer.compare((await canvas(1)).data, kept.data), 0)
  await page.locator('.stage').screenshot({ path: 'test-results/issue-2-Custom.png' })
  await button('Ink').click()
  pass('original, split and processed views on all swatches leave both canvases unchanged')

  // 8. A burst of edits ends on the last value.
  await page.evaluate(async () => {
    const input = document.querySelector<HTMLInputElement>('[aria-label="Coverage reduction"]')
    if (!input) throw Error('no coverage field')
    for (let i = 0; i < 60; i++) {
      input.value = String(i === 59 ? 25 : (i * 37) % 100)
      input.dispatchEvent(new Event('input', { bubbles: true }))
      // Straddle the render delay so some workers start and are replaced.
      await new Promise((r) => setTimeout(r, i % 6 === 0 ? 130 : 8))
    }
  })
  await ready()
  const burst = await canvas(1)
  await slide('Coverage reduction', 80)
  assert.notEqual(Buffer.compare((await canvas(1)).data, burst.data), 0)
  await slide('Coverage reduction', 25)
  assert.equal(Buffer.compare((await canvas(1)).data, burst.data), 0)
  pass('60 rapid edits settle on the same pixels as a single edit')

  // 9. An enlarged draft would turn dots into blocks, so a close look renders every output pixel.
  await button('Exact preview').click() // Off.
  await set('Width', 280)
  const size = async () => (await canvas(1)).w
  assert.equal(await size(), 1800)
  for (let i = 0; i < 8; i++) await button('Zoom in').click()
  await page.waitForFunction(() => document.querySelectorAll('canvas')[1].width === 3307)
  await ready()
  await shape('Diamond').check()
  await ready()
  assert.equal(await size(), 3307) // Edits up close stay exact.
  await button('Fit').click()
  await slide('Coverage reduction', 30)
  assert.equal(await size(), 1800)
  pass('zooming into a screen shows real dots, and the fitted view keeps the faster draft')

  // 10. Separate tones, edges, stochastic dots and wear, each undone by a reset.
  await open(
    'tones.svg',
    svg(
      'width="60mm" height="30mm" viewBox="0 0 60 30"',
      '<path d="M0 0h20v30H0z" fill="#000"/><path d="M20 0h20v30H20z" fill="#808080"/><path d="M40 0h16v30H40z" fill="#fff"/>' +
        '<path d="M57 0h2v30h-2z" fill="#f00" opacity=".2"/>',
    ),
  )
  await button('Exact preview').click()
  await ready()
  const plain = await canvas(1)
  const bands = async () => {
    const c = await canvas(1)
    return [40, 280, 510].map((x) => Math.round(mean(c, x, 40, x + 120, 310)))
  }
  await page.getByLabel('Separate shadows, midtones and highlights').check()
  await slide('Shadows', 70)
  await slide('Midtones', 30)
  await slide('Highlights', 10)
  assert.deepEqual(await bands(), [30, 70, 90])
  await toggle('Halftone').click()
  await ready()
  for (const name of ['Circle', 'Stochastic']) {
    await shape(name).check()
    await ready()
    for (const [i, tone] of (await bands()).entries()) assert(Math.abs(tone - [30, 70, 90][i]) <= 1, name)
    await page.locator('.stage').screenshot({ path: `test-results/tones-${name}.png` })
  }
  assert.equal(await page.getByLabel('Frequency', { exact: true }).count(), 0)
  await set('Dot size', 0.5)
  const dots = await canvas(1)
  for (let y = 0; y < 60; y++)
    for (let x = 0; x < 60; x++)
      assert.equal(dots.at(x, y)[3], dots.at(x - (x % 6), y - (y % 6))[3]) // 0.5 mm is 6 px.
  await button('Preflight').click()
  assert.equal(await page.getByText('0.51 mm · 6.0 px').count(), 2)
  await button('Prepare').click()
  pass('separate tones reach 30, 70 and 90% with round and stochastic dots of whole size')

  await slide('Wear', 60)
  const worn = await canvas(1)
  assert(Buffer.compare(worn.data, dots.data))
  const less = await bands()
  assert(less.every((v, i) => v < [30, 70, 90][i]), less.join())
  await set('Variation', 2)
  assert(Buffer.compare((await canvas(1)).data, worn.data))
  await button('Undo').click()
  await ready()
  assert.equal(Buffer.compare((await canvas(1)).data, worn.data), 0)
  await page.screenshot({ path: 'test-results/wear.png' })
  await toggle('Halftone').click()
  const faint = async () => mean(await canvas(1), 675, 40, 695, 310)
  await ready()
  assert((await faint()) > 5)
  await slide('Remove faint pixels', 30)
  assert.equal(await faint(), 0)
  await button('Reset settings').click()
  await ready()
  assert.equal(Buffer.compare((await canvas(1)).data, plain.data), 0)
  assert.equal(await page.getByLabel('Shadows', { exact: true }).count(), 0)
  pass('wear repeats after undo, faint pixels go, and reset clears every new setting')

  // 11. An image as pattern, and recipes.
  await open('flat.svg', svg('width="60mm" height="30mm" viewBox="0 0 60 30"', '<path d="M0 0h50v30H0z" fill="#2a7"/>'))
  await button('Exact preview').click()
  await toggle('Halftone').click()
  await ready()
  const letter = new PNG({ width: 200, height: 160 })
  for (let y = 0; y < 160; y++)
    for (let x = 0; x < 200; x++) {
      // An L in the middle square. Outside of it the image is black and must be ignored.
      const ink = x < 20 || x >= 180 || (x >= 60 && x < 85 && y >= 30 && y < 130) || (x >= 60 && x < 140 && y >= 105 && y < 130)
      letter.data.set(ink ? [0, 0, 0, 255] : [0, 0, 0, 0], (y * 200 + x) * 4)
    }
  const pattern = (name: string, buffer: Buffer) =>
    page.getByLabel('Pattern image').setInputFiles({ name, mimeType: 'image/png', buffer })
  await pattern('L.png', PNG.sync.write(letter))
  await shape('Custom').waitFor()
  await ready()
  assert(await shape('Custom').isChecked())
  assert.deepEqual([await value('Frequency'), await value('Angle')], ['12', '0'])
  // The L covers about 15.6% of its cell of 25 px.
  await slide('Coverage reduction', 84)
  const marks = await canvas(1)
  assert(Math.abs(mean(marks, 50, 50, 550, 300) - 16) < 1)
  const inked = (u: number, v: number) => marks.at(Math.floor((4 + u) * 25), Math.floor((4 + v) * 25))[3]
  assert.deepEqual([inked(0.32, 0.5), inked(0.7, 0.73), inked(0.7, 0.4), inked(0.1, 0.5)].map((a) => a > 127), [true, true, false, false]) // prettier-ignore
  await page.locator('.stage').screenshot({ path: 'test-results/pattern.png' })
  await pattern('broken.png', Buffer.from('no image'))
  await page.getByText('This image could not be read').waitFor()
  await pattern('white.png', PNG.sync.write(new PNG({ width: 9, height: 9 })))
  await page.getByText('too little contrast').waitFor()
  assert.equal(Buffer.compare((await canvas(1)).data, marks.data), 0)
  pass('an image becomes an upright screen of the requested tone, and unusable images change nothing')

  await page.getByText('Recipes', { exact: true }).click()
  await page.getByLabel('Recipe name').fill('My letters')
  await button('Save recipe').click()
  await button('Vintage').click()
  await ready()
  assert.equal(await value('Wear'), '45')
  assert.equal(await shape('Custom').count(), 0)
  assert.equal(await value('Width'), '60')
  await button('My letters').click()
  await ready()
  assert.equal(Buffer.compare((await canvas(1)).data, marks.data), 0)
  await button('Undo').click()
  await ready()
  assert.equal(await value('Wear'), '45')
  // Recipes survive a reload, leave as a file and come back.
  const [file] = await Promise.all([page.waitForEvent('download'), button('Export recipes').click()])
  const saved = readFileSync(await file.path())
  await button('Delete recipe My letters').click()
  assert.equal(await button('My letters').count(), 0)
  const recipes = (buffer: Buffer) =>
    page.getByLabel('Recipe file').setInputFiles({ name: 'r.json', mimeType: 'application/json', buffer })
  await recipes(Buffer.from('[{"name":"x","settings":{"lpi":0}}]'))
  await page.getByText('The recipes could not be read.').waitFor()
  await recipes(saved)
  await button('My letters').waitFor()
  await page.screenshot({ path: 'test-results/recipes.png' })
  page.once('dialog', (d) => d.accept())
  await page.reload()
  await ready()
  await page.getByText('Recipes', { exact: true }).click()
  await button('My letters').click()
  await ready()
  assert(await shape('Custom').isChecked())
  pass('recipes keep the print size, undo in one step, survive a reload and travel as a file with their pattern')

  assert.deepEqual(outside, [])
  assert.deepEqual(errors, [])
  pass('no outside request or console error · Chromium ' + browser.version())
} finally {
  await browser.close()
}
