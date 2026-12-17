// Exercise the same project with both Rust renderers. The contact sheet is a
// local review aid. Pixel equality alone cannot tell us whether a finish looks good.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { fixture } from './mcp-host'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { JSDOM } from 'jsdom'
import { PNG } from 'pngjs'
import { initWasm } from '@resvg/resvg-wasm'
import { inspect, inspectSvg, pack, load } from '../src/files'
import { png } from '../src/png'
import { advance, base, header, rust } from '../src/model'
import {
  defaultLighting,
  goldStyles,
  materials,
  studioBytes,
  mixPart,
  type MixFinish,
  type Studio,
  type Finish,
} from '../src/studio'
import { objectShapes, objectNames } from '../src/svgObjects'
import { svgPixels, withObjects } from '../src/svgPixels'
import { loadEngine, sourceOf } from './support'

const { DOMParser, XMLSerializer } = new JSDOM('').window
Object.assign(globalThis, { DOMParser, XMLSerializer })
await initWasm(readFileSync(createRequire(import.meta.url).resolve('@resvg/resvg-wasm/index_bg.wasm')))
const engine = await loadEngine()
const svg = new Uint8Array(readFileSync('src/circuit.svg'))
const source = inspect('circuit.svg', svg)
const settings = { ...base, width: 30.48 }
const plan = header(settings, source)
rust(engine, plan)
const [w, h] = plan.subarray(12, 14)
const original = svgPixels(inspectSvg(svg).normalized, w, h)
const finishes = ['none', 'gold', 'chrome', 'vintage', ...materials, 'wear'] as const
for (const pro of [false, true]) {
  const tag = pro ? 'studio-pro' : 'studio'
  const sheet = new PNG({ width: 4 * w, height: 3 * h })
  for (const [index, finish] of finishes.entries()) {
    const studio: Studio = {
      samples: [
        [0xe2ec52, 5, 0, 0, 0],
        [0xfff9ed, 5, 0, 0, 0],
      ],
      finish,
      ...(pro && finish !== 'none' && { lighting: defaultLighting(finish) }),
      strength: finish === 'wear' ? 45 : 100,
      invert: false,
    }
    const head = header({ ...settings, studio }, source, w, h)
    const pixels = original.slice()
    const prefix = studioBytes(studio)
    assert.ok(prefix)
    const frame = () => Buffer.concat([Buffer.from(head.buffer), prefix, Buffer.from(pixels)])
    const input = frame()
    const native = spawnSync('target/release/romy-dtf', ['batch-render'], {
      input,
      maxBuffer: input.length + 65536,
      timeout: 10000,
    })
    assert.equal(native.status, 0)
    rust(engine, head, pixels, prefix)
    assert.ok(head[31] > 0)
    assert.ok(frame().equals(native.stdout), finish)
    assert.equal(Buffer.from(pixels).equals(Buffer.from(original)), finish === 'none')
    for (let y = 0; y < h; y++)
      sheet.data.set(
        pixels.subarray(4 * y * w, 4 * (y + 1) * w),
        4 * ((y + Math.floor(index / 4) * h) * sheet.width + (index % 4) * w),
      )
  }
  // Raw RGBA hash of the pre-Studio reference, independent of PNG compression.
  if (!pro)
    assert.equal(
      createHash('sha256').update(sheet.data).digest('hex'),
      '1e0bd85796970642982628c24d49134432c979485464d8fce3361d9b52ecc7f5',
    )
  if (pro)
    assert.equal(
      createHash('sha256').update(sheet.data).digest('hex'),
      '6cc4f57819456d86c0ad9e962971f11505581fa9d13e8deb22dfcc0b73d46b4a',
    )
  mkdirSync('test-results', { recursive: true })
  writeFileSync(`test-results/${tag}-proof.png`, PNG.sync.write(sheet))
  // Composite only the proof copy over an opaque shirt swatch. Leave the
  // tested PNG pixels on transparent film so the export checks stay independent.
  const board = new PNG({ width: 4 * w, height: 3 * h })
  for (let i = 0; i < sheet.data.length; i += 4) {
    const alpha = sheet.data[i + 3] / 255
    for (const [channel, fabric] of [15, 22, 32].entries())
      board.data[i + channel] = Math.round(sheet.data[i + channel] * alpha + fabric * (1 - alpha))
    board.data[i + 3] = 255
  }
  writeFileSync(`test-results/${tag}-ink.png`, PNG.sync.write(board))
}
console.log(
  'PASS Classic and Studio Circuit original and eleven finishes match byte for byte in native Rust and WASM',
)

// Real Rust HTTP route in the isolated stdio fixture, without binding a socket.
const server = await fixture()
try {
  for (const [alloy, name] of goldStyles.entries()) {
    const layer: Studio = {
      samples: [[0, 100, 0, 0, 0]],
      invert: false,
      finish: 'gold',
      strength: 91,
      lighting: { angle: 307, depth: 61, roughness: 22, alloy },
    }
    const head = header(
      { ...settings, studio: layer, screen: true, reduction: 23, shape: 'custom', pattern: '00000000' },
      source,
      w,
      h,
    )
    const prefix = studioBytes(
      layer,
      Uint8Array.from({ length: 4096 }, (_, i) => (i * 31) % 256),
    )
    assert.ok(prefix)
    const pixels = original.slice()
    const frame = () => Buffer.concat([Buffer.from(head.buffer), prefix, Buffer.from(pixels)])
    const response = await server.request('/api/render', {
      headers: { Authorization: 'Bearer fixture' },
      method: 'POST',
      body: new Uint8Array(frame()),
    })
    assert.equal(response.status, 200)
    rust(engine, head, pixels, prefix)
    assert.ok(Buffer.from(await response.arrayBuffer()).equals(frame()), name)
  }
  console.log('PASS Studio gold presets and custom halftone match through the native render route')
} finally {
  await server.close()
}

// Two separate SVG paths plus two colors on the wear layer.
const artwork = inspectSvg(svg).normalized
assert.equal(objectNames(artwork).length, 4)
const mixed: Studio = {
  samples: [{ tool: 'object', object: 1, subtract: 0 }],
  finish: 'gold',
  invert: false,
  strength: 100,
  layers: [
    { samples: [{ tool: 'object', object: 2, subtract: 0 }], finish: 'chrome', invert: false, strength: 100 },
    { samples: [[0xee5035, 8, 0, 0, 0]], finish: 'wear', invert: false, strength: 55 },
  ],
}
const first = await load('Circuit 08.svg', svg)
let example = first
for (const count of [0, 1, 2]) {
  const { layers, ...firstEffect } = mixed
  const studio = count ? { ...firstEffect, layers: layers?.slice(0, count) } : firstEffect
  example = advance(example, { ...first.snapshots[0], studio })
}
const saved = new Uint8Array(await (await pack(example)).arrayBuffer())
const reopened = await load('Circuit-08-layers.mdtf', saved)
assert.deepEqual(reopened, example)
assert.equal(reopened.snapshots[reopened.cursor].width, 300)
writeFileSync('test-results/Circuit-08-layers.mdtf', saved)
const mixHead = header({ ...settings, studio: mixed }, source, w, h)
const mixPixels = original.slice()
const mask = withObjects(engine, studioBytes(mixed), objectShapes(artwork, mixed), w, h)
assert.ok(mask)
const frame = () => Buffer.concat([Buffer.from(mixHead.buffer), mask, Buffer.from(mixPixels)])
const nativeMix = spawnSync('target/release/romy-dtf', ['batch-render'], {
  input: frame(),
  maxBuffer: frame().length + 65536,
  timeout: 10000,
})
assert.equal(nativeMix.status, 0)
rust(engine, mixHead, mixPixels, mask)
assert.ok(frame().equals(nativeMix.stdout))
let warm = 0,
  cold = 0,
  worn = 0
for (let i = 0; i < original.length; i += 4) {
  if (original[i + 3] === 0) assert.equal(mixPixels[i + 3], 0)
  if (original[i + 3] !== 255) continue
  if (original[i] === 226) {
    assert.equal(mixPixels[i + 3], 255)
    if (mixPixels[i] > mixPixels[i + 2] + 40) warm++
  } else if (original[i] === 255) {
    assert.equal(mixPixels[i + 3], 255)
    if (mixPixels[i + 2] > mixPixels[i] + 15) cold++
  } else if (mixPixels[i + 3] < 255) worn++
}
assert.ok(warm > 1000 && cold > 1000 && worn > 100)
const proof = new PNG({ width: w * 2, height: h })
for (let row = 0; row < h; row++) {
  proof.data.set(original.subarray(row * w * 4, (row + 1) * w * 4), row * w * 8)
  proof.data.set(mixPixels.subarray(row * w * 4, (row + 1) * w * 4), row * w * 8 + 4 * w)
}
writeFileSync('test-results/studio-layers.png', PNG.sync.write(proof))
console.log('PASS isolated SVG bolt in Gold, number in Chrome and red accents in Wear, native/WASM parity')

// Local editable study, one history step per finish. The final step
// demonstrates three isolated materials on the original SVG at 300 mm.
let series = first
for (const finish of materials) {
  const studio: Studio = {
    strength: 100,
    invert: false,
    samples: mixed.samples.concat([{ tool: 'object', object: 2, subtract: 0 }]),
    finish,
  }
  series = advance(series, { ...first.snapshots[0], studio })
}
const treatment: Studio = {
  ...mixed,
  finish: 'holographic',
  layers: [
    { samples: [{ tool: 'object', object: 2, subtract: 0 }], finish: 'liquid', strength: 100, invert: false },
    { samples: [[0xee5035, 8, 0, 0, 0]], finish: 'embroidery', scale: 165, strength: 100, invert: false },
  ],
}
series = advance(series, { ...first.snapshots[0], studio: treatment })
const sample = new Uint8Array(await (await pack(series)).arrayBuffer())
assert.deepEqual(await load('Circuit-08-materials.mdtf', sample), series)
writeFileSync('test-results/Circuit-08-materials.mdtf', sample)
const show: Studio = {
  ...treatment,
  lighting: defaultLighting(treatment.finish),
  layers: treatment.layers?.map((layer) => ({ ...layer, lighting: defaultLighting(layer.finish) })),
}
let proProject = first
for (const finish of finishes) {
  if (finish === 'none') continue
  for (let alloy = 0; alloy < (finish === 'gold' ? goldStyles.length : 1); alloy++) {
    const studio: Studio = {
      strength: finish === 'wear' ? 45 : 100,
      invert: false,
      samples: [...mixed.samples, { tool: 'object', object: 2, subtract: 0 }],
      finish,
      lighting: { ...defaultLighting(finish), alloy },
    }
    proProject = advance(proProject, { ...first.snapshots[0], studio })
  }
}
proProject = advance(proProject, { ...first.snapshots[0], studio: show })
const proSave = new Uint8Array(await (await pack(proProject)).arrayBuffer())
assert.deepEqual(await load('Circuit-08-Studio.mdtf', proSave), proProject)
writeFileSync('test-results/Circuit-08-Studio.mdtf', proSave)
// Fixed contact sheet of six same-mask treatments. Edit the history on the original SVG.
const pairs: [MixFinish, MixFinish][] = [
  ['gold', 'glitter'],
  ['chrome', 'holographic'],
  ['gold', 'puff'],
  ['chrome', 'neon'],
  ['gold', 'embroidery'],
  ['gold', 'cracked'],
]
const sheet = new PNG({ width: 3 * w, height: 2 * h })
let library = first
for (const [i, [finish, accent]] of pairs.entries()) {
  const studio: Studio = {
    ...mixed,
    samples: [...mixed.samples, { tool: 'object', object: 2, subtract: 0 }],
    finish,
    lighting: defaultLighting(finish),
    mix: [mixPart(accent)],
    layers: [
      {
        samples: [[0xee5035, 8, 0, 0, 0]],
        invert: false,
        strength: 100,
        finish: 'embroidery',
        lighting: defaultLighting('embroidery'),
      },
    ],
  }
  library = advance(library, { ...first.snapshots[0], studio })
  const head = header({ ...settings, studio }, source, w, h)
  const pixels = original.slice()
  const prefix = withObjects(engine, studioBytes(studio), objectShapes(artwork, studio), w, h)
  assert(prefix)
  const frame = () => Buffer.concat([Buffer.from(head.buffer), prefix, Buffer.from(pixels)])
  const input = frame()
  const out = spawnSync('target/release/romy-dtf', ['batch-render'], {
    input,
    maxBuffer: input.length + 65536,
    timeout: 10000,
  })
  assert.equal(out.status, 0)
  rust(engine, head, pixels, prefix)
  assert(frame().equals(out.stdout), finish + ' + ' + accent)
  for (let j = 0; j < w * h; j++) {
    const offset = 4 * ((Math.floor(i / 3) * h + Math.floor(j / w)) * sheet.width + (i % 3) * w + (j % w))
    const alpha = pixels[j * 4 + 3] / 255
    for (let k = 0; k < 3; k++)
      sheet.data[offset + k] = Math.round(pixels[j * 4 + k] * alpha + [15, 22, 32][k] * (1 - alpha))
    sheet.data[offset + 3] = 255
  }
}
writeFileSync('test-results/Circuit-08-mixes.png', PNG.sync.write(sheet))
const hero: Studio = {
  ...mixed,
  lighting: { ...defaultLighting('gold'), alloy: 2 },
  mix: [
    { ...mixPart('puff'), strength: 65 },
    { ...mixPart('glitter'), strength: 53, scale: 135 },
  ],
  layers: [
    {
      samples: [{ tool: 'object', object: 2, subtract: 0 }],
      finish: 'liquid',
      strength: 100,
      invert: false,
      lighting: defaultLighting('liquid'),
      mix: [{ ...mixPart('holographic'), strength: 65 }],
    },
    {
      samples: [
        { tool: 'object', object: 0, subtract: 0 },
        { tool: 'object', object: 3, subtract: 0 },
      ],
      finish: 'embroidery',
      strength: 100,
      invert: false,
      lighting: defaultLighting('embroidery'),
      mix: [{ ...mixPart('gold'), strength: 54, alloy: 2 }],
    },
  ],
}
library = advance(library, { ...first.snapshots[0], studio: hero })
const sampleMix = new Uint8Array(await (await pack(library)).arrayBuffer())
assert.deepEqual(await load('Circuit-08-Mix.mdtf', sampleMix), library)
writeFileSync('test-results/Circuit-08-Mix.mdtf', sampleMix)
console.log('PASS six same-mask mixes, native and WASM parity, editable Studio history and SVG objects')
if (process.argv.includes('--detail')) {
  // Structured lettering and tight counters at the actual design size.
  const trail = new Uint8Array(readFileSync('src/summit.svg'))
  const club = await load('Summit.svg', trail)
  const [sw, sh] = [686, 784]
  const crest = svgPixels(inspectSvg(trail).normalized, sw, sh)
  const comparison = new PNG({ width: sw * 2, height: sh })
  const lettering: Studio = {
    samples: [[0xf7e5b7, 5, 0, 0, 0]],
    invert: false,
    finish: 'gold',
    strength: 100,
    lighting: defaultLighting('gold'),
  }
  const custom: Studio = {
    ...lettering,
    layers: [
      {
        samples: [[0x4ab9af, 4, 0, 0, 0]],
        invert: false,
        finish: 'holographic',
        strength: 87,
        lighting: defaultLighting('holographic'),
      },
      {
        samples: [[0xff593f, 4, 0, 0, 0]],
        invert: false,
        finish: 'puff',
        strength: 100,
        lighting: defaultLighting('puff'),
      },
    ],
  }
  const trailState = advance(advance(club, { ...club.snapshots[0], studio: lettering }), {
    ...club.snapshots[0],
    studio: custom,
  })
  const trailSave = new Uint8Array(await (await pack(trailState)).arrayBuffer())
  assert.deepEqual(await load('Summit-Studio.mdtf', trailSave), trailState)
  writeFileSync('test-results/Summit-Studio.mdtf', trailSave)
  const emblem = crest.slice()
  const cmd = header(trailState.snapshots[trailState.cursor], club.source, sw, sh)
  rust(engine, cmd, emblem, studioBytes(custom))
  for (let i = 0; i < sw * sh; i++) {
    assert.equal(emblem[i * 4 + 3], crest[i * 4 + 3])
    const offset = (i + Math.floor(i / sw) * sw) * 4
    for (const [delta, pixels] of [
      [0, crest],
      [sw * 4, emblem],
    ] as const) {
      const alpha = pixels[i * 4 + 3] / 255
      for (let j = 0; j < 3; j++)
        comparison.data[offset + delta + j] = Math.round(pixels[i * 4 + j] * alpha + 30 * (1 - alpha))
      comparison.data[offset + delta + 3] = 255
    }
  }
  writeFileSync('test-results/summit-comparison.png', PNG.sync.write(comparison))
  // Also export a full-sized example with the regular sRGB PNG encoder.
  for (const [label, treatment] of [
    ['Studio', show],
    ['Mix', hero],
  ] as const) {
    const full = header({ ...first.snapshots[0], studio: treatment }, source)
    rust(engine, full)
    const [cw, ch] = full.subarray(12, 14)
    assert.deepEqual([cw, ch, full[14]], [3543, 2480, 11811])
    full[10] = cw
    full[11] = ch
    const proofPixels = svgPixels(artwork, cw, ch)
    const steps = withObjects(engine, studioBytes(treatment), objectShapes(artwork, treatment), cw, ch)
    assert.ok(steps)
    const command = () => Buffer.concat([Buffer.from(full.buffer), steps, Buffer.from(proofPixels)])
    const sent = command()
    const actual = spawnSync('target/release/romy-dtf', ['batch-render'], {
      input: sent,
      maxBuffer: sent.length + 65536,
      timeout: 60000,
    })
    assert.equal(actual.status, 0)
    rust(engine, full, proofPixels, steps)
    assert.ok(command().equals(actual.stdout))
    const output = Buffer.from(png(proofPixels, cw, ch, full[14]))
    const density = output.indexOf('pHYs') + 4
    assert.deepEqual(
      [output.readUInt32BE(density), output.readUInt32BE(density + 4), output[density + 8]],
      [11811, 11811, 1],
    )
    assert.ok(PNG.sync.read(output).data.equals(Buffer.from(proofPixels)))
    writeFileSync('test-results/Circuit-08-' + label + '-300mm.png', output)
    console.log('PASS Circuit 08 ' + label + ' at 300 mm, native and WASM, decoded RGBA and density')
  }
  // Compare curved outlines, small holes, broad fills and isolated colors.
  const svgFlower = new Uint8Array(readFileSync('src/dahlia.svg'))
  const flower = inspect('dahlia.svg', svgFlower)
  const [fw, fh] = [344, 400]
  const bloom = svgPixels(inspectSvg(svgFlower).normalized, fw, fh)
  const flowers = new PNG({ width: fw * 4, height: fh * 2 })
  const gold = new PNG({ width: fw * 4, height: fh * 2 })
  const petals: Studio = { samples: [[0xff89b4, 4, 0, 0, 0]], invert: false, strength: 100, finish: 'gold' }
  let flowerProject = await load('Dahlia.svg', svgFlower)
  for (const [idx, id] of (
    ['none', 'gold', 'liquid', 'holographic', 'embroidery', 'puff', 'glitter', 'neon'] as const
  ).entries()) {
    const make = (finish: Finish, alloy = 0): Studio => ({
      ...petals,
      finish,
      ...(finish !== 'none' && { lighting: { ...defaultLighting(finish), alloy } }),
    })
    const example = make(id)
    if (idx) flowerProject = advance(flowerProject, { ...flowerProject.snapshots[0], studio: example })
    for (const [paper, studio] of [
      [flowers, example],
      [gold, idx ? make('gold', idx - 1) : make('none')],
    ] as const) {
      const px = bloom.slice()
      const hd = header({ ...base, width: (fw * 25.4) / 300, studio }, flower, fw, fh)
      rust(engine, hd, px, studioBytes(studio))
      const tile = new PNG({ width: fw, height: fh })
      tile.data.set(px)
      for (let j = 0; j < px.length; j += 4) {
        assert.equal(px[j + 3], bloom[j + 3])
        const alpha = px[j + 3] / 255
        for (let c = 0; c < 3; c++)
          tile.data[j + c] = Math.round(px[j + c] * alpha + [15, 22, 32][c] * (1 - alpha))
        tile.data[j + 3] = 255
      }
      PNG.bitblt(tile, paper, 0, 0, fw, fh, (idx % 4) * fw, Math.floor(idx / 4) * fh)
    }
  }
  const flowerBytes = new Uint8Array(await (await pack(flowerProject)).arrayBuffer())
  assert.deepEqual(await load('Dahlia-Studio.mdtf', flowerBytes), flowerProject)
  writeFileSync('test-results/Dahlia-Studio.mdtf', flowerBytes)
  writeFileSync('test-results/dahlia-studio.png', PNG.sync.write(flowers))
  writeFileSync('test-results/dahlia-gold.png', PNG.sync.write(gold))
  const width = 1200,
    height = 840
  const pixels = svgPixels(artwork, width, height)
  const detail = new PNG({ width: 4 * 320, height: 2 * 340 })
  const layers: Studio[] = materials.map((finish) => ({
    strength: 100,
    invert: false,
    finish,
    lighting: defaultLighting(finish),
    samples: [{ tool: 'object', object: 2, subtract: 0 }],
  }))
  layers.push(show)
  for (const [idx, s] of layers.entries()) {
    const head = header({ ...base, width: 101.6, studio: s }, source, width, height)
    const out = pixels.slice()
    rust(engine, head, out, withObjects(engine, studioBytes(s), objectShapes(artwork, s), width, height))
    const preview = new PNG({ width, height })
    preview.data.set(out)
    if (idx === 7) writeFileSync('test-results/Circuit-08-materials.png', PNG.sync.write(preview))
    for (let i = 0; i < preview.data.length; i += 4) {
      const alpha = out[i + 3] / 255
      for (let j = 0; j < 3; j++) preview.data[i + j] = Math.round(out[i + j] * alpha + 19 * (1 - alpha))
      preview.data[i + 3] = 255
    }
    PNG.bitblt(preview, detail, 670, 100, 320, 340, (idx % 4) * 320, Math.floor(idx / 4) * 340)
  }
  writeFileSync('test-results/material-detail.png', PNG.sync.write(detail))
}

// Opt in to the larger memory footprint. One clear column separates two
// otherwise identical solid areas at the operator's full press dimensions.
if (process.argv.includes('--press')) {
  for (const finish of finishes) {
    if (finish !== 'none') checkPress(finish)
  }
}
if (process.argv.includes('--mix-press')) checkPress('gold', true)
function checkPress(finish: Finish, combined = false) {
  const studio: Studio = {
    lighting: defaultLighting(finish),
    samples: [[0xffffff, 0, 1, 1, 0]],
    ...(combined && { mix: [mixPart('puff'), mixPart('glitter'), mixPart('holographic')] }),
    finish,
    strength: 100,
    invert: false,
  }
  const head = header({ ...base, width: 450, studio }, sourceOf('press.png', '', 450, 500))
  rust(engine, head)
  const [width, height] = head.subarray(12, 14)
  assert.deepEqual([width, height], [5315, 5906])
  head[10] = width
  head[11] = height
  const prefix = studioBytes(studio)
  assert.ok(prefix)
  const offset = head.byteLength + prefix.length
  const frame = Buffer.alloc(offset + width * height * 4, 255)
  frame.set(new Uint8Array(head.buffer))
  frame.set(prefix, head.byteLength)
  const pixels = new Uint8ClampedArray(frame.buffer, frame.byteOffset + offset, frame.length - offset)
  const gap = Math.floor(width / 2)
  for (let y = 0; y < height; y++) pixels[4 * (y * width + gap) + 3] = 0
  const start = performance.now()
  const native = spawnSync('target/release/romy-dtf', ['batch-render'], {
    input: frame,
    maxBuffer: frame.length + 65536,
    timeout: 60000,
  })
  assert.equal(native.status, 0)
  const middle = performance.now()
  rust(engine, head, pixels, prefix)
  const end = performance.now()
  assert.equal(head[31], gap * height)
  if (finish === 'cracked' || finish === 'wear') {
    assert(head[17] < (width - 1) * height && head[17] > gap * height)
  } else {
    assert.equal(head[17], (width - 1) * height)
    assert(pixels.subarray(0, 4 * gap).some((v) => v !== 255))
  }
  const blank = Buffer.alloc(gap * 4, 255)
  for (let y = 0; y < height; y++) {
    const start = 4 * (y * width + gap)
    assert.equal(pixels[start + 3], 0)
    assert.ok(frame.subarray(offset + start + 4, offset + start + 4 + blank.length).equals(blank))
  }
  frame.set(new Uint8Array(head.buffer))
  assert.ok(frame.equals(native.stdout))
  console.log(
    'PASS 450 × 500 mm at 300 ppi, connected mask, clear barrier, native/WASM parity',
    combined ? 'gold+puff+glitter+holographic' : finish,
    Math.round(middle - start),
    Math.round(end - middle),
    'ms',
  )
}
