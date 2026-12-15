import test from 'node:test'
import assert from 'node:assert/strict'
import { JSDOM } from 'jsdom'
import { insertChunk as insert } from './png-fixture.mjs'
import { inspect, inspectSvg, load, pack } from '../src/files'
import { heightMM, unconfirmed, widthAt } from '../src/model'
import { png } from '../src/png'

const { window: w } = new JSDOM('')
Object.assign(globalThis, { DOMParser: w.DOMParser, XMLSerializer: w.XMLSerializer })
const svg = (attrs: string, content = '<path d="M0 0h1v1z"/>') =>
  new TextEncoder().encode(`<svg xmlns="http://www.w3.org/2000/svg" ${attrs}>${content}</svg>`)
const blank = (width: number, height: number, ppm = 10000) =>
  png(new Uint8ClampedArray(width * height * 4), width, height, ppm)

test('PNG fixture chunks include a valid checksum for the type and payload', () => {
  // Standard PNG pHYs chunk for 300 ppi on both axes.
  const data = [0, 0, 46, 35, 0, 0, 46, 35, 1]
  const block = insert(new Uint8Array(), 'pHYs', data, 0)
  assert.equal(block.toString('hex'), '000000097048597300002e2300002e230178a53f76')
})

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
// Structure copied from Inkscape 1.4.4 and Affinity 3.3.3 exports. See issue #17.
const dtd = '<!DOCTYPE svg PUBLIC "-//W3C//DTD SVG 1.1//EN" "http://www.w3.org/Graphics/SVG/1.1/DTD/svg11.dtd">'
const bytes = (text: string) => new TextEncoder().encode(text)
test('editor data is left out of the render copy and the original bytes stay intact', async () => {
  const file = bytes(`<?xml version="1.0"?>${dtd}<svg width="80mm" height="60mm" viewBox="0 0 80 60"
    xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink"
    xmlns:inkscape="http://www.inkscape.org/namespaces/inkscape" xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#"
    xmlns:sodipodi="http://sodipodi.sourceforge.net/DTD/sodipodi-0.dtd" xmlns:affinity="https://www.affinity.studio/"
    inkscape:export-filename="C:\\art\\out.png" sodipodi:docname="a.svg">
    <sodipodi:namedview pagecolor="#fff"><inkscape:grid type="xygrid"/></sodipodi:namedview>
    <metadata><rdf:RDF><rdf:li>text</rdf:li></rdf:RDF></metadata>
    <defs><linearGradient id="a"><stop stop-color="#0a0"/></linearGradient>
    <linearGradient id="b" xlink:href="#a" gradientTransform="rotate(20)"/></defs>
    <g inkscape:label="Layer 1"><rect width="9" height="9" style="fill:url(#b)"/></g></svg>`)
  const doc = await load('a.svg', file.slice())
  assert.equal(Buffer.compare(doc.source.bytes, file), 0)
  assert.deepEqual([doc.source.mm, doc.source.notes], [80, []])
  const { normalized } = inspectSvg(file)
  assert.doesNotMatch(normalized, /namedview|grid|RDF|metadata|label|export-filename|DOCTYPE/)
  assert.match(normalized, /xlink:href="#a"/)
  assert.match(normalized, /fill:url\(#b\)/)
})
test('a DOCTYPE is accepted only without an internal subset', () => {
  const body = '<svg xmlns="http://www.w3.org/2000/svg" width="1mm" height="1mm"><path/></svg>'
  for (const head of [dtd, '<!DOCTYPE svg>', "<!doctype svg SYSTEM 'a.dtd' >"])
    assert.equal(inspectSvg(bytes(head + body)).mm, 1, head)
  for (const head of [
    '<!DOCTYPE svg [<!ENTITY ns "http://www.w3.org/2000/svg">]>',
    '<!DOCTYPE svg SYSTEM ">" [<!ATTLIST svg onload CDATA "x">]>',
    '<!DOCTYPE svg []>',
    dtd + dtd,
  ])
    assert.throws(() => inspectSvg(bytes(head + body)), /^Error: entity$/, head)
  // Removing the declaration must not assemble a script tag from its surroundings.
  assert.throws(() => inspectSvg(bytes(`<svg xmlns="http://www.w3.org/2000/svg"><scr${dtd}ipt/></svg>`)), /unsafe/)
})
test('gradients may only link to the same file', () => {
  const link = (value: string, tag = 'linearGradient') =>
    inspectSvg(
      svg('viewBox="0 0 1 1" xmlns:xlink="http://www.w3.org/1999/xlink"', `<${tag} xlink:href="${value}"/>`),
    )
  assert(link('#a') && link('#a', 'radialGradient'))
  for (const value of ['a.svg#a', 'https://example.test/#a', '//example.test/#a', 'data:,#a', ''])
    assert.throws(() => link(value), /unsafe/, value)
  assert.throws(() => link('#a', 'path'), /unsafe/)
  assert.throws(() => link('#a', 'use'), /unsupported/)
})
test('style blocks accept class colors and strokes and nothing else', () => {
  const style = (css: string, attrs = '') =>
    inspectSvg(svg('viewBox="0 0 1 1"', `<style ${attrs}>${css}</style><path class="b"/>`))
  for (const css of [
    '',
    '.b{fill:#b08539;}.c{fill:#ed1b24;}',
    '\n .cls-1, .cls-2 { fill: none; stroke: rgb(0, 0, 0); stroke-width: 1.5px }\n .st0{display:none;}',
    '<![CDATA[.st0{clip-path:url(#SVGID_2_);fill-rule:evenodd}]]>',
  ])
    assert(style(css, 'type="text/css"').normalized.includes('class="b"'), css)
  for (const css of [
    '@import "https://example.test/a";',
    '@font-face{font-family:a;src:url(https://example.test/a)}',
    '@media print{.b{fill:red}}',
    '.b{fill:url(https://example.test/a)}',
    '.b{fill:url(//example.test/a)}',
    '.b{fill:u\\72l(https://example.test/a)}',
    '.b{fill:url/**/(https://example.test/a)}',
    '.b{fill:image-set("https://example.test/a" 1x)}',
    '.b{fill:url(data:image/png;base64,AA)}',
  ])
    assert.throws(() => style(css), /^Error: unsafe$/, css)
  for (const css of ['.b{filter:url(#a)}', '.b{filter : url(#a)}', '.b{mask:url(#a)}'])
    assert.throws(() => style(css), /^Error: unsupported$/, css)
  for (const css of [
    '.b{fill:red!important}',
    '.b:hover{fill:red}',
    'path{fill:red}',
    '.b .c{fill:red}',
    '.b{fill:red',
    '.b{fill}',
    '.b{fill:red}}',
    '.b{unknown:a}',
  ])
    assert.throws(() => style(css), /^Error: paint$/, css)
  assert.throws(() => style('.b{fill:red}', 'media="print"'), /paint/)
  assert.throws(() => style('.b{fill:red}'.repeat(2001)), /size/)
})
test('unknown foreign elements and active content stay blocked', () => {
  for (const payload of [
    '<h:img xmlns:h="http://www.w3.org/1999/xhtml" src="https://example.test/a"/>',
    '<x:y xmlns:x="https://example.test/"/>',
    '<switch><g/></switch>',
    '<g xmlns:i="http://ns.adobe.com/AdobeIllustrator/10.0/"><i:a/><script/></g>',
    '<metadata><script/></metadata>',
    '<g onclick="x"/>',
  ])
    assert.throws(() => inspectSvg(svg('viewBox="0 0 1 1"', payload)), /un(safe|supported)/, payload)
})
test('effects set to none draw nothing and do not block the file', () => {
  const path = (attrs: string) => inspectSvg(svg('viewBox="0 0 1 1"', `<path ${attrs}/>`))
  for (const attrs of [
    'style="fill:#000;marker:none;marker-start:none;marker-end : none;filter:none;vector-effect:none;mask:none"',
    'filter="none" mask="none" marker-mid="none" vector-effect="none"',
  ])
    assert(path(attrs), attrs)
  for (const attrs of [
    'style="marker:none;marker-start:url(#a)"',
    'style="filter:none url(#a)"',
    'style="filter:nonexistent"',
    'style="filter : url(#a)"',
    'style="mask\n:\turl(#a)"',
    'style="marker-end :url(#a)"',
    'style="vector-effect : non-scaling-stroke"',
    'mask="url(#a)"',
    'vector-effect="non-scaling-stroke"',
  ])
    assert.throws(() => path(attrs), /^Error: unsupported$/, attrs)
})
// Page sizes written by Affinity 3.3.3 for a 100 mm page at 72 ppi and an A4 page at 300 ppi. See issue #25.
test('an SVG without a physical unit reports its page in document pixels', async () => {
  for (const [attrs, px, ppi, mm] of [
    ['width="100%" height="100%" viewBox="0 0 284 284"', 284, 72, 100.189],
    ['width="284px" height="284px"', 284, 72, 100.189],
    ['width="100%" height="100%" viewBox="0 0 2481 3508"', 2481, 300, 210.058],
    ['width="200" viewBox="0 0 100 50"', 200, 96, 52.917],
    ['height="50" viewBox="0 0 100 50"', 100, 96, 26.458],
  ] as const) {
    const found = inspectSvg(svg(attrs)).px!
    assert(Math.abs(found - px) < 1e-9, attrs)
    assert.equal(widthAt(found, ppi), mm, attrs)
  }
  for (const attrs of ['width="50mm" height="50mm"', 'height="2in" viewBox="0 0 1 1"', 'width="9000mm" height="9000mm"'])
    assert.equal((await load('a.svg', svg(attrs))).source.px, undefined, attrs)
  assert.equal(inspect('a.png', blank(40, 40, 1)).px, undefined)
})
// One physical axis fixes the print size, whichever it is. CSS gives the pixels of the other axis 1/96 in.
test('an SVG with mixed units keeps its physical size and does not ask for a resolution', async () => {
  for (const [attrs, mm, height] of [
    ['width="96px" height="50mm"', 25.4, 50],
    ['width="96" height="2in"', 25.4, 50.8],
    ['width="50mm" height="96px"', 50, 25.4],
    ['width="72pt" height="96px"', 25.4, 25.4],
    ['width="96px" height="50mm" viewBox="0 0 284 284"', 25.4, 50],
    ['width="100%" height="50mm" viewBox="0 0 200 100"', 100, 50],
    ['width="50mm" height="100%" viewBox="0 0 200 100"', 50, 25],
  ] as const) {
    const doc = await load('a.svg', svg(attrs))
    assert.equal(doc.source.px, undefined, attrs)
    assert(!unconfirmed(doc), attrs)
    assert.equal(doc.snapshots[0].width, mm, attrs)
    assert.equal(heightMM(doc.snapshots[0], doc.source), height, attrs)
  }
  // A unit counts only on a usable length.
  for (const attrs of ['width="96px" height="0mm"', 'width="96px" height="-5mm"', 'width="xmm" height="96px"']) {
    const doc = await load('a.svg', svg(attrs + ' viewBox="0 0 96 96"'))
    assert.equal(Math.round(doc.source.px!), 96, attrs)
    assert(unconfirmed(doc), attrs)
  }
})
