import test from 'node:test'
import assert from 'node:assert/strict'
import { JSDOM } from 'jsdom'
import { crc32 } from 'node:zlib'
import { inspect, inspectSvg, load, pack } from '../src/files'
import { heightMM } from '../src/model'
import { png } from '../src/png'

const { window: w } = new JSDOM('')
Object.assign(globalThis, { DOMParser: w.DOMParser, XMLSerializer: w.XMLSerializer })
const svg = (attrs: string, content = '<path d="M0 0h1v1z"/>') =>
  new TextEncoder().encode(`<svg xmlns="http://www.w3.org/2000/svg" ${attrs}>${content}</svg>`)
const blank = (width: number, height: number, ppm = 10000) =>
  png(new Uint8ClampedArray(width * height * 4), width, height, ppm)
// Insert a chunk, after IHDR by default.
function insert(file: Uint8Array, type: string, data: number[], at = 33) {
  const body = Buffer.from([...Buffer.from(type), ...data])
  const ends = Buffer.alloc(8)
  ends.writeUInt32BE(data.length)
  ends.writeUInt32BE(crc32(body), 4)
  return new Uint8Array(
    Buffer.concat([file.subarray(0, at), ends.subarray(0, 4), body, ends.subarray(4), file.subarray(at)]),
  )
}

test('SVG physical sizes accept valid number forms and only warn when scale is inferred', () => {
  for (const [attrs, mm, notes] of [
    ['width=".5in" height=".5in"', 12.7, []],
    ['width="1e2mm" height="5e1mm"', 100, []],
    ['width="+50mm" height="50mm"', 50, []],
    ['width=" 50mm " height="50mm"', 50, []],
    ['width="72pt" height="6pc"', 25.4, []],
    ['height="50mm" viewBox="0 0 2 1"', 100, []],
    ['width="96" height="96"', 25.4, ['scale']],
    ['width="100%" height="100%" viewBox="0 0 2 1"', 280, ['scale']],
  ] as const) {
    const result = inspectSvg(svg(attrs))
    assert(Math.abs(result.mm - mm) < 1e-9, `${attrs}: ${result.mm}`)
    assert.deepEqual(result.notes, notes, attrs)
  }
})
test('a source outside the 1 to 2,000 mm range asks for confirmation instead of clamping silently', async () => {
  for (const size of ['9000mm', '0.5mm']) {
    const doc = await load('a.svg', svg(`width="${size}" height="${size}"`))
    assert([1, 2000].includes(doc.snapshots[0].width))
    assert.deepEqual(doc.source.notes, ['scale'])
  }
  assert.deepEqual(inspect('a.png', blank(40, 40, 1)).notes, ['scale'])
})
test('PNG density must be metric and equal on both axes', () => {
  const doc = inspect('a.png', blank(3000, 1500, 11811))
  assert.equal(doc.mm.toFixed(2), '254.00')
  assert.equal(heightMM({ width: 254 } as never, doc), 127)
  const at = 33 + 13 + 8 // after IHDR and sRGB, start of the pHYs data
  const uneven = blank(40, 20)
  new DataView(uneven.buffer).setUint32(at + 4, 5000)
  const unitless = blank(40, 20)
  unitless[at + 8] = 0
  for (const file of [uneven, unitless]) {
    const { mm, notes } = inspect('a.png', file)
    assert.equal(mm, (40 * 25.4) / 300)
    assert.deepEqual(notes, ['scale'])
  }
})
test('a 72 ppi PNG too large to export at 300 ppi keeps its bytes and stored size', async () => {
  const file = blank(2000, 2000, 2835)
  const doc = await load('a.png', file.slice())
  const saved = await load('a.mdtf', new Uint8Array(await (await pack(doc)).arrayBuffer()))
  for (const { source, snapshots } of [doc, saved]) {
    assert.equal(Buffer.compare(source.bytes, file), 0)
    assert.equal(source.mm, 2_000_000 / 2835)
    assert.deepEqual(source.notes, [])
    assert.deepEqual([snapshots[0].width, snapshots[0].ppi], [705.467, 300])
  }
})
test('PNG orientation swaps the axes the way the browser decoder does', () => {
  const exif = (orientation: number, little = false) =>
    little
      ? [0x49, 0x49, 42, 0, 8, 0, 0, 0, 1, 0, 0x12, 1, 3, 0, 1, 0, 0, 0, orientation, 0, 0, 0]
      : [0x4d, 0x4d, 0, 42, 0, 0, 0, 8, 0, 1, 1, 0x12, 0, 3, 0, 0, 0, 1, 0, orientation, 0, 0]
  const size = (data: number[]) => {
    const { width, height, mm } = inspect('a.png', insert(blank(40, 20), 'eXIf', data))
    return [width, height, mm]
  }
  for (const o of [1, 2, 3, 4]) assert.deepEqual(size(exif(o)), [40, 20, 4])
  for (const o of [5, 6, 7, 8]) {
    assert.deepEqual(size(exif(o)), [20, 40, 2])
    assert.deepEqual(size(exif(o, true)), [20, 40, 2])
  }
  const late = insert(blank(40, 20), 'eXIf', exif(6), blank(40, 20).length - 12)
  assert.equal(inspect('a.png', late).width, 40)
  // Truncated or out-of-range metadata is ignored.
  for (const bad of [[], [0x4d], exif(6).slice(0, 15), [0x4d, 0x4d, 0, 42, 255, 255, 255, 255, 0, 1]])
    assert.deepEqual(size(bad), [40, 20, 4])
})
test('size limits hold at their boundaries', () => {
  const resize = (width: number, height: number) => {
    const file = blank(1, 1)
    const view = new DataView(file.buffer)
    view.setUint32(16, width)
    view.setUint32(20, height)
    return () => inspect('a.png', file)
  }
  assert.equal(resize(5000, 5000)().width, 5000)
  assert.equal(resize(16384, 1500)().width, 16384)
  for (const [x, y] of [
    [5001, 5000],
    [16385, 1000],
    [0, 10],
    [10, 0],
    [0xffffffff, 0xffffffff],
  ])
    assert.throws(resize(x, y), /size/)
  assert.throws(() => inspect('a.svg', new Uint8Array(4_000_001).fill(32)), /size/)
  assert.throws(() => inspectSvg(svg('width="1"', '<g/>'.repeat(12001))), /size/)
})
test('wrong or damaged files report a file problem rather than a render failure', () => {
  const broken = blank(40, 20)
  broken[37] = 0xff // sRGB chunk name
  broken.fill(0xff, 46, 50) // and the next chunk length
  for (const [file, code] of [
    [new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 16]), /^unsupported$/], // JPEG
    [new TextEncoder().encode('RIFF____WEBP'), /^svg$/],
    [new TextEncoder().encode('<html/>'), /^svg$/],
    [blank(1, 1).slice(0, 20), /^png$/],
    [broken, /^png$/],
    [insert(blank(4, 4), 'acTL', [0, 0, 0, 1, 0, 0, 0, 0]), /^unsupported$/],
  ] as const)
    assert.throws(() => inspect('a', file), { message: code })
})
test('active or external SVG is rejected, including CSS functions other than url()', () => {
  for (const payload of [
    '<rect fill="url(//example.test/a)"/>',
    '<rect fill="&#117;rl(https://example.test/a)"/>',
    '<rect style="fill:image-set(\'https://example.test/a\' 1x)"/>',
    '<rect style="fill:src(\'https://example.test/a\')"/>',
    '<style>@import "https://example.test/a"</style>',
    '<use href="https://example.test/a#b"/>',
    '<linearGradient xmlns:x="http://www.w3.org/1999/xlink" x:href="https://example.test/a#b"/>',
    '<foreignObject/>',
    '<animate attributeName="x"/>',
    '<a href="javascript:void 0"/>',
    '<g xml:base="https://example.test/"/>',
  ])
    assert.throws(() => inspectSvg(svg('viewBox="0 0 1 1"', payload)), /^Error: un(safe|supported)$/, payload)
  assert(inspectSvg(svg('viewBox="0 0 1 1"', '<rect fill="url(#local)"/>')))
})
