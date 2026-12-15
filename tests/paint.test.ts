// Draws through the bundled resvg build. Every accepted color must reach the pixels, and everything the
// renderer would replace or drop must be refused first. Expected values match Chromium 153.
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { JSDOM } from 'jsdom'
import { initWasm, Resvg } from '@resvg/resvg-wasm'
import { inspectSvg } from '../src/files'

const { window: w } = new JSDOM('')
Object.assign(globalThis, { DOMParser: w.DOMParser, XMLSerializer: w.XMLSerializer })
await initWasm(readFileSync('node_modules/@resvg/resvg-wasm/index_bg.wasm'))

const defs =
  '<linearGradient id="g"><stop stop-color="#0a0"/></linearGradient><clipPath id="c"><path d="M0 0h5v10H0z"/></clipPath>'
const file = (body: string) =>
  new TextEncoder().encode(
    `<svg xmlns="http://www.w3.org/2000/svg" width="10mm" height="10mm" viewBox="0 0 10 10">${defs}${body}</svg>`,
  )
// Straight RGBA at one point of a 20 × 20 px render, the way the worker draws an imported file.
function pixel(body: string, x = 10, y = 10) {
  const svg = inspectSvg(file(body)).normalized.replace(/^<[^\s/>]+/, '$& width="20" height="20"')
  const { pixels } = new Resvg(svg, { font: { loadSystemFonts: false } }).render()
  const [r, g, b, a] = pixels.subarray((y * 20 + x) * 4, (y * 20 + x) * 4 + 4)
  return [...[r, g, b].map((v) => (a ? Math.round((v * 255) / a) : 0)), a]
}
const near = (actual: number[], expected: readonly number[], label: string) =>
  assert(
    actual.every((v, i) => Math.abs(v - expected[i]) <= 2),
    `${label}: ${actual} instead of ${expected}`,
  )
// The same declarations as an inline style, a class rule and, for one property, an attribute.
const forms = (css: string) => {
  const box = (attrs: string) => `<rect width="10" height="10" ${attrs}/>`
  const [name, value, ...more] = css.split(/[:;]/)
  return [
    box(`style="${css}"`),
    `<style>.a{${css}}</style>${box('class="a"')}`,
    ...(more.length ? [] : [box(`${name.trim()}="${value.trim()}"`)]),
  ]
}
const refused = (css: string, code: RegExp) => {
  for (const body of forms(css)) assert.throws(() => inspectSvg(file(body)), code, body)
}

test('accepted colors reach the pixels in inline styles, class rules and attributes', () => {
  for (const [value, expected] of [
    ['red', [255, 0, 0, 255]],
    ['DarkBlue', [0, 0, 139, 255]],
    ['#1e90ff', [30, 144, 255, 255]],
    ['#F00', [255, 0, 0, 255]],
    ['#f008', [255, 0, 0, 136]],
    ['#ff000080', [255, 0, 0, 128]],
    ['rgb(30,144,255)', [30, 144, 255, 255]],
    ['rgb( 30 , 144 , 255 )', [30, 144, 255, 255]],
    ['rgb(30 144 255)', [30, 144, 255, 255]],
    ['rgba(255,0,0,.5)', [255, 0, 0, 128]],
    ['rgb(33.3%,66.6%,12.2%)', [85, 170, 31, 255]],
    ['hsl(120,100%,50%)', [0, 255, 0, 255]],
    ['hsla(120,100%,50%,0.25)', [0, 255, 0, 64]],
    ['url(#g)', [0, 170, 0, 255]],
    ['url(#g) red', [0, 170, 0, 255]],
    ['none', [0, 0, 0, 0]],
    ['transparent', [0, 0, 0, 0]],
  ] as const)
    for (const body of forms(`fill:${value}`)) near(pixel(body), expected, body)
  for (const body of forms('color:#0aa;fill:currentColor')) near(pixel(body), [0, 170, 170, 255], body)
  // Black is what the renderer uses for a color it does not know.
  const names = readFileSync('src/css.ts', 'utf8').match(/'transparent [\s\S]*?yellowgreen'/)![0]
  const all = names.match(/[a-z]+/g)!.filter((n) => !/^(transparent|black)$/.test(n))
  assert.equal(all.length, 146)
  for (const name of all) assert.notDeepEqual(pixel(forms(`fill:${name}`)[0]), [0, 0, 0, 255], name)
})
test('accepted opacity and stops keep their alpha', () => {
  for (const [css, a] of [
    ['opacity:.5', 128],
    ['opacity:50%', 128],
    ['opacity:5e-1', 128],
    ['opacity:1.', 255],
    ['opacity:1.5', 255],
    ['fill-opacity:.25', 64],
    ['fill-opacity:.5;opacity:.5', 64],
  ] as const)
    for (const body of forms(css)) assert(Math.abs(pixel(body)[3] - a) <= 1, body)
  const stop = (css: string) => `<linearGradient id="s"><stop style="${css}"/></linearGradient><path d="M0 0h10v10H0z" fill="url(#s)"/>`
  near(pixel(stop('stop-color:#f00010;stop-opacity:.5')), [240, 0, 16, 128], 'stop')
  near(pixel(stop('stop-color:rgba(240,0,16,.5)')), [240, 0, 16, 128], 'stop alpha')
})
test('values the renderer would replace or drop are refused everywhere', () => {
  for (const value of [
    'var(--brand,red)',
    'color(display-p3 1 0 0)',
    'color-mix(in srgb,red,blue)',
    'lab(50% 40 59)',
    'oklch(60% .2 30)',
    'hwb(120 0% 0%)',
    'light-dark(red,blue)',
    'hsl(120deg,100%,50%)',
    'hsl(200.5,33.3%,41.7%)',
    'rgb(12.5,99.4,200.5)',
    'rgb(10%,20,30)',
    'rgb(255 0 0 / 50%)',
    'rgba(255,0,0,50%)',
    'rebeccapurple',
    'currentcolor',
    'context-fill',
    'inherit',
    'Canvas',
    "url('#g')",
    'url(#g) var(--a)',
    '#ggg',
    'None',
    '12',
    'red blue',
    'red!important',
    'red !important',
    '',
  ])
    refused(`fill:${value}`, /^Error: paint$/)
  for (const css of [
    'opacity:calc(0.5)',
    'opacity:var(--a,.5)',
    'fill-opacity:half',
    'stroke-width:-3',
    'stroke-width:1vw',
    'stroke-width:calc(1px)',
    'stroke-miterlimit:0',
    'stroke-dasharray:4 -2',
    'stroke-linejoin:arcs',
    'clip-path:circle(5px)',
    "clip-path:url('#c')",
    'display:contents',
    'mix-blend-mode:plus-lighter',
    'color-interpolation:linearRGB',
    'paint-order:fill fill',
  ])
    refused(css, /^Error: paint$/)
  // Properties that only a browser applies, and syntax that hides a declaration from the renderer.
  const style = (css: string) => `<path style="${css}"/>`
  for (const css of [
    'transform:translate(10px,0)',
    'width:10px',
    'rotate:45deg',
    'all:initial',
    '--brand:red',
    'FILL:red',
    ';fill:red',
    'fill:red;;stroke:red',
    'fill',
    "font-family:'a;fill:red",
  ])
    assert.throws(() => inspectSvg(file(style(css))), /^Error: paint$/, css)
  assert.throws(() => inspectSvg(file('<rect width="calc(10px)" height="10"/>')), /^Error: paint$/)
})
test('effects are refused with any spacing', () => {
  for (const name of ['filter', 'mask', 'marker', 'marker-end', 'vector-effect'])
    for (const colon of [':', ' :', ' : ', '\n:\t'])
      refused(`${name}${colon}url(#c)`, /^Error: unsupported$/)
})
test('an inline style wins over a class rule, which wins over an attribute', () => {
  const box = '<rect width="10" height="10" fill="#f00" class="a b"'
  near(pixel(`<style>.a{fill:#0aa}</style>${box} style="fill:#1e90ff"/>`), [30, 144, 255, 255], 'inline')
  near(pixel(`<style>.a{fill:#0aa}</style>${box}/>`), [0, 170, 170, 255], 'class')
  near(pixel(`<style>.b{fill:#0aa}.a{fill:#1e90ff}</style>${box}/>`), [30, 144, 255, 255], 'last rule')
  near(pixel(`${box} style="fill:#0aa;fill:#1e90ff"/>`), [30, 144, 255, 255], 'last declaration')
  assert.throws(() => inspectSvg(file(`${box} style="fill:#0aa !important;fill:#1e90ff"/>`)), /paint/)
})
test('styles written by Inkscape and Affinity still draw', () => {
  for (const css of [
    // Inkscape 0.9x writes every property. Text and filter properties have nothing to act on.
    "color:#000000;font-style:normal;font-size:medium;line-height:1.25;font-family:'Open Sans', sans-serif;-inkscape-font-specification:'Open Sans, Normal';text-indent:0;text-decoration-line:none;letter-spacing:normal;writing-mode:lr-tb;baseline-shift:baseline;white-space:normal;clip-rule:nonzero;display:inline;overflow:visible;visibility:visible;opacity:1;isolation:auto;mix-blend-mode:normal;color-interpolation:sRGB;color-interpolation-filters:linearRGB;solid-color:#000000;solid-opacity:1;vector-effect:none;fill:#1e90ff;fill-opacity:1;fill-rule:nonzero;stroke:none;stroke-width:1px;stroke-linecap:butt;stroke-linejoin:miter;stroke-miterlimit:4;stroke-dasharray:none;stroke-dashoffset:0;stroke-opacity:1;marker:none;paint-order:stroke fill markers;color-rendering:auto;image-rendering:auto;shape-rendering:auto;text-rendering:auto;enable-background:accumulate",
    'fill:rgb(30,144,255);',
    'fill-rule:evenodd;clip-rule:evenodd;stroke-linejoin:round;stroke-miterlimit:2;fill:rgb(30,144,255);',
    '\n  fill : #1e90ff ;\n',
  ])
    near(pixel(`<rect width="10" height="10" style="${css}"/>`), [30, 144, 255, 255], css)
  const clipped = '<rect width="10" height="10" style="fill:#1e90ff;clip-path:url(#c)"/>'
  assert.deepEqual([pixel(clipped, 4)[3], pixel(clipped, 15)[3]], [255, 0])
  const blended = '<rect width="10" height="10" fill="#4080c0"/><rect width="10" height="10" style="fill:#c08040;mix-blend-mode:multiply"/>'
  near(pixel(blended), [48, 64, 48, 255], 'multiply')
})
test('white space written as XML entities separates classes and values like a plain space', () => {
  const rules = '<style>.a{fill:#f00}.b{opacity:.5}.c{display:none}</style>'
  const box = (attrs: string) => `<rect width="10" height="10" ${attrs}/>`
  for (const s of ['&#9;', '&#10;', '&#13;', '&#x9;&#xA;', '  ', ' &#10; ']) {
    near(pixel(`${rules}${box(`class="a${s}b"`)}`), [255, 0, 0, 128], `two classes ${s}`)
    near(pixel(`${rules}${box(`class="${s}a${s}"`)}`), [255, 0, 0, 255], `outer ${s}`)
    assert.equal(pixel(`${rules}${box(`class="a${s}c"`)}`)[3], 0, `hidden ${s}`)
    near(pixel(box(`fill="url(${s}#g${s})"`)), [0, 170, 0, 255], `link ${s}`)
    near(pixel(`<style>.a{fill:url(${s}#g${s})}</style>${box('class="a"')}`), [0, 170, 0, 255], `rule ${s}`)
    near(pixel(`<rect x="${s}4" width="6${s}" height="10" fill="${s}#f00" opacity=".5${s}"/>`), [255, 0, 0, 128], `length ${s}`)
  }
  // Text after a comment in a style block reaches the renderer.
  near(pixel(`<style>.b{fill:#00f}<!-- x -->.a{fill:#f00}</style>${box('class="a"')}`), [255, 0, 0, 255], 'comment')
  // A browser does not treat these as separators, and the renderer sometimes does.
  for (const s of ['&#160;', '&#x2003;', '&#x2028;'])
    for (const body of [box(`fill="url(${s}#g)"`), box(`style="fill:${s}#f00"`), `<style>.a{fill:${s}#f00}</style>`])
      assert.throws(() => inspectSvg(file(body)), /^Error: (paint|unsafe)$/, body)
  const bytes = file(box('class="a&#9;b"'))
  const copy = bytes.slice()
  assert.match(inspectSvg(bytes).normalized, /class="a b"/)
  assert.deepEqual(bytes, copy)
})
