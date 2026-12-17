import test from 'node:test'
import assert from 'node:assert/strict'
import { JSDOM } from 'jsdom'
import { advance, base, header, rust, patternText, addPattern, type Settings } from '../src/model'
import { load, pack } from '../src/files'
import { capture } from '../src/recipes'
import {
  canTint,
  defaultLighting,
  finishes,
  goldStyles,
  hasFinish,
  hasRelief,
  materials,
  studioBytes,
  studioSettings,
  type Studio,
  type Sample,
} from '../src/studio'
import { loadEngine, sourceOf } from './support'

const engine = await loadEngine()
const red: Sample = [0xff0000, 0, 0, 0, 0]
const seed: Sample = [0xff0000, 0, 1, 1, 0]
const metal: Studio = { samples: [red], finish: 'gold', strength: 100, invert: false }
const original = new Uint8ClampedArray([
  255, 0, 0, 255, 255, 0, 0, 127, 0, 0, 255, 255, 255, 0, 0, 255, 255, 0, 0, 0, 0, 0, 255, 255, 255, 0, 0,
  255, 255, 0, 0, 255,
])
function run(studio: Studio | undefined, extra: Partial<Settings> = {}) {
  const settings = { ...base, ...extra, studio }
  const h = header(settings, sourceOf('small.png', '', 4, 2), 4, 2)
  const out = original.slice()
  rust(engine, h, out, studioBytes(studio, extra.shape === 'custom' ? new Uint8Array(4096) : undefined))
  return { out, selected: h[31], visible: h[17], coverage: h[16] }
}
test('finishes preserve transparency, original pixels outside the mask and repeatable output', () => {
  const results = new Set<string>()
  for (const finish of ['gold', 'chrome', 'vintage'] as const) {
    const studio = { ...metal, finish }
    const { out, selected } = run(studio)
    assert.equal(selected, 5)
    assert.deepEqual(run(studio).out, out)
    assert.deepEqual(run({ ...studio, strength: 0 }).out, original)
    for (let i = 0; i < original.length; i += 4) {
      assert.equal(out[i + 3], original[i + 3])
      const a = out.slice(i, i + 4),
        b = original.slice(i, i + 4)
      if (!b[3] || b[2]) assert.deepEqual(a, b)
      else assert.notDeepEqual(a, b)
    }
    results.add(out.join())
  }
  assert.equal(results.size, 3)
  assert.deepEqual(run(undefined).out, original)
  assert.deepEqual(run({ ...metal, finish: 'none' }).out, original)
})
test('mask combines, inverts, protects and removes without corrupting print checks', () => {
  const connected = { ...metal, samples: [seed] }
  const cut = run({ ...connected, finish: 'remove' })
  assert.equal(cut.selected, 2)
  assert.equal(cut.visible, 5)
  assert.equal(cut.out[3], 0)
  assert.equal(cut.out[15], 255)
  assert.equal(cut.coverage, 625000)
  const selected = run({ ...metal, samples: [red, [0xff0000, 0, 1, 1, 1]], invert: true })
  assert.equal(selected.selected, 4)
  const kept = run(
    { ...connected, finish: 'protect' },
    { custom: true, color: '#ff0000', tolerance: 0, clean: true, screen: true, reduction: 100, edge: 100 },
  )
  assert.deepEqual(kept.out.slice(0, 8), original.slice(0, 8))
  assert.equal(kept.visible, 2)
  const both = run(connected, { shape: 'custom', pattern: '01234567', screen: true, reduction: 25 })
  assert.equal(both.selected, 2)
  assert.equal(run({ ...metal, samples: [seed, [0x0000ff, 0, 0, 0, 0]] }).selected, 4)
})
test('invalid samples, unknown operations, incomplete frames and mismatched versions are refused', () => {
  for (const input of [
    { samples: [] },
    { samples: [...Array(9).fill(red)] },
    { samples: [[1, 0, 1, 0, 0]] },
    { samples: [[1, 0, 0, 0, 1]] },
    { finish: 'unexpected' },
    { strength: 101 },
    { invert: 0 },
    { extra: true },
  ]) {
    assert.throws(() => studioSettings({ ...metal, ...input }), /project/)
  }
  const h = header({ ...base, studio: metal }, sourceOf('a.svg', '', 4, 2), 4, 2)
  assert.throws(() => rust(engine, h, original.slice()), /size/)
  h[0] = 2
  assert.throws(() => rust(engine, h, original.slice(), studioBytes(metal)), /range/)
})
test('masked project keeps history, bytes and redo under the MDTF metadata limit, recipes exclude positions', async () => {
  const { DOMParser, XMLSerializer } = new JSDOM('').window
  Object.assign(globalThis, { DOMParser, XMLSerializer })
  const bytes = new TextEncoder().encode(
    '<svg xmlns="http://www.w3.org/2000/svg" width="50mm" height="10mm"><rect width="100%" height="100%"/></svg>',
  )
  let doc = await load('test.svg', bytes)
  const samples: Sample[] = Array.from({ length: 8 }, (_, i) => [
    0xffffff,
    100,
    65535,
    65535,
    i === 0 ? 0 : 1,
  ])
  for (let i = 0; i < 100; i++) {
    const [next, pattern] = addPattern(doc, patternText(new Uint8Array(4096).fill(i % 8)))
    doc = advance(next, {
      ...base,
      width: 1000.001,
      ppi: 1200,
      lpi: 150,
      angle: 180,
      reduction: 100,
      shadows: 100,
      highlights: 100,
      clean: true,
      shape: 'custom',
      pattern,
      detail: 99,
      detailWidth: 1.999,
      wear: 99,
      wearSize: 19.999,
      seed: 9999,
      dot: 1.999,
      edge: 100,
      studio: { ...metal, samples, finish: i % 2 ? 'chrome' : 'vintage' },
    })
  }
  doc.cursor = 98
  const saved = await pack(doc)
  const opened = await load('test.mdtf', new Uint8Array(await saved.arrayBuffer()))
  assert.deepEqual(opened, doc)
  assert.equal(opened.snapshots[99].studio?.finish, 'chrome')
  assert.equal(capture('Mask', opened.snapshots[98], opened.patterns).settings.studio, undefined)
})

test('overlapping effects use the top visible layer, with independent undo and portable object, brush and lasso masks', async () => {
  const top: Studio = { ...metal, finish: 'chrome', samples: [seed] }
  const both = { ...metal, layers: [top] }
  assert.deepEqual(run(both).out.slice(0, 8), run(top).out.slice(0, 8))
  assert.deepEqual(run({ ...metal, layers: [{ ...top, hidden: true }] }).out, run(metal).out)
  assert.deepEqual(run({ ...metal, layers: [{ ...top, strength: 0 }] }).out, run(metal).out)
  assert.equal(run({ ...metal, layers: [{ ...top, finish: 'remove' }] }).visible, 5)
  const { DOMParser, XMLSerializer } = new JSDOM('').window
  Object.assign(globalThis, { DOMParser, XMLSerializer })
  const src = new TextEncoder().encode(
    '<svg xmlns="http://www.w3.org/2000/svg" width="50mm" height="10mm"><rect width="100%" height="100%"/></svg>',
  )
  const first = await load('roundtrip.svg', src)
  const studio: Studio = {
    ...metal,
    layers: [
      { ...top, samples: [{ tool: 'object', object: 0, subtract: 0 }] },
      {
        ...top,
        finish: 'wear',
        samples: [{ tool: 'brush', points: [0, 1, 65000, 5500], size: 25, subtract: 0 }],
      },
      {
        ...metal,
        hidden: true,
        samples: [{ tool: 'lasso', points: [1, 0, 35000, 120, 16000, 60000], size: 1, subtract: 0 }],
      },
    ],
  }
  const doc = advance(advance(first, { ...base, studio }), { ...base, studio: both })
  doc.cursor = 1
  const saved = await pack(doc)
  assert.deepEqual(await load('roundtrip.mdtf', new Uint8Array(await saved.arrayBuffer())), doc)
  const invalid = advance(first, {
    ...base,
    studio: { ...metal, samples: [{ tool: 'object', object: 1, subtract: 0 }] },
  })
  await assert.rejects(
    load('invalid.mdtf', new Uint8Array(await (await pack(invalid)).arrayBuffer())),
    /project/,
  )
  assert.throws(() => studioSettings({ ...metal, layers: [top, top, top, top] }), /project/)
  assert.throws(
    () => studioSettings({ ...metal, samples: [{ tool: 'lasso', points: [0, 1], size: 1, subtract: 0 }] }),
    /project/,
  )
})

for (const mode of ['Classic', 'Studio'])
  test(mode + ' materials respect masks, strength, alpha, print statistics and visibility', () => {
    const w = 144,
      h = 84
    const fixture = new Uint8ClampedArray(w * h * 4)
    for (let i = 0; i < w * h; i++) {
      const x = i % w
      fixture.set(
        x === 0
          ? [250, 9, 70, 0]
          : x === 1
            ? [255, 0, 0, 118]
            : x < w / 2
              ? [255, 0, 0, 255]
              : [0, 80, 170, 255],
        4 * i,
      )
    }
    const paint = (studio: Studio) => {
      const src = sourceOf('colors.png', '', w, h)
      const head = header({ ...base, width: 12.192, studio }, src, w, h)
      const pixels = fixture.slice()
      rust(engine, head, pixels, studioBytes(studio))
      return { pixels, head }
    }
    const results = new Set<string>()
    const effects = mode === 'Classic' ? materials : finishes.filter(hasFinish)
    for (const finish of effects) {
      const studio = {
        ...metal,
        finish,
        ...(mode === 'Studio' && { lighting: defaultLighting(finish) }),
        strength: finish === 'wear' ? 45 : 100,
      }
      const { pixels, head } = paint(studio)
      assert.equal(head[31], (w / 2 - 1) * h)
      if (studio.lighting) {
        const adjusted = (v: Partial<typeof studio.lighting>) =>
          paint({ ...studio, lighting: { ...defaultLighting(finish), ...v } }).pixels
        if (hasRelief(finish)) {
          assert.notDeepEqual(adjusted({ depth: 10 }), pixels, finish + ' relief')
          assert.notDeepEqual(adjusted({ angle: 329 }), pixels, finish + ' light')
        }
        assert.notDeepEqual(adjusted({ roughness: 90 }), pixels, finish + ' roughness')
        if (finish === 'gold')
          assert.equal(
            new Set(goldStyles.map((_, alloy) => adjusted({ alloy }).join())).size,
            goldStyles.length,
          )
      }
      assert.deepEqual(paint(studio).pixels, pixels)
      assert.deepEqual(paint({ ...studio, hidden: true }).pixels, fixture)
      assert.deepEqual(paint({ ...studio, strength: 0 }).pixels, fixture)
      assert.notDeepEqual(paint({ ...studio, scale: 165 }).pixels, pixels)
      assert.notDeepEqual(paint({ ...studio, strength: 32 }).pixels, pixels)
      if (canTint(finish)) assert.notDeepEqual(paint({ ...studio, tint: '#12abff' }).pixels, pixels)
      const protectedLayer: Studio = { ...metal, finish: 'protect' }
      assert.deepEqual(paint({ ...studio, layers: [protectedLayer] }).pixels, fixture)
      let visible = 0,
        partial = 0,
        alpha = 0
      for (let i = 0; i < w * h; i++) {
        const a = pixels[4 * i + 3],
          x = i % w
        if (x === 0 || x >= w / 2)
          assert.deepEqual(pixels.subarray(4 * i, 4 * i + 4), fixture.subarray(4 * i, 4 * i + 4))
        if (finish === 'cracked' || finish === 'wear') assert(a <= fixture[4 * i + 3])
        else assert.equal(a, fixture[4 * i + 3])
        if (a) visible++
        if (a && a < 255) partial++
        alpha += a
      }
      assert.equal(visible, head[17])
      assert.equal(partial, head[18])
      assert.equal(Math.floor((alpha * 1e6) / (255 * w * h)), head[16])
      if (finish === 'cracked') assert(visible < (w - 1) * h && partial > h)
      results.add(Buffer.from(pixels).toString('base64'))
    }
    assert.equal(results.size, effects.length)
  })
test('material fields are bounded, portable, and never leak into an inactive opcode', () => {
  for (const change of [
    { scale: 24 },
    { scale: 201 },
    { scale: 67.5 },
    { tint: 'fff' },
    { tint: 123 },
    { finish: 'gold', scale: 100 },
    { finish: 'liquid', tint: '#aaffcc' },
  ])
    assert.throws(() => studioSettings({ ...metal, finish: 'neon', ...change }), /project/)
  const neon = studioSettings({ ...metal, finish: 'neon', scale: 121, tint: '#FF00bB' })
  assert.equal(neon.tint, '#ff00bb')
  assert.deepEqual(studioBytes(neon)?.slice(0, 9), new Uint8Array([11, 100, 0, 1, 121, 1, 255, 0, 187]))
  assert.deepEqual(studioBytes({ ...neon, hidden: true }), studioBytes({ ...metal, finish: 'none' }))
  assert.deepEqual(run({ ...neon, hidden: true, layers: [metal] }).out, run(metal).out)
})

test('Studio lighting is strict, little endian and compatible with mixed Classic layers', () => {
  const lighting = { angle: 359, depth: 100, roughness: 0, alloy: 6 }
  const gold = studioSettings({ ...metal, lighting, scale: 146 })
  assert.deepEqual(
    studioBytes(gold)?.slice(0, 14),
    new Uint8Array([129, 100, 0, 1, 146, 0, 0, 0, 0, 103, 1, 100, 0, 6]),
  )
  assert.deepEqual(studioBytes({ ...gold, hidden: true }), studioBytes({ ...metal, finish: 'none' }))
  assert.deepEqual(run({ ...metal, layers: [gold] }).out, run(gold).out)
  assert.deepEqual(run({ ...gold, layers: [metal] }).out, run(metal).out)
  assert.deepEqual(
    run({ ...gold, layers: [{ ...metal, finish: 'liquid' }] }).out,
    run({ ...metal, finish: 'liquid' }).out,
  )
  for (const change of [
    { angle: -1 },
    { angle: 360 },
    { angle: 0.1 },
    { depth: 101 },
    { roughness: '8' },
    { alloy: 7 },
    { bad: true },
  ])
    assert.throws(() => studioSettings({ ...gold, lighting: { ...lighting, ...change } }), /project/)
  for (const finish of ['none', 'remove', 'protect', 'chrome'])
    assert.throws(() => studioSettings({ ...metal, lighting, finish }), /project/)
})

test('mixed finishes share one mask, respect the layer above and only erode alpha explicitly', () => {
  const w = 180,
    h = 120
  const fixture = new Uint8ClampedArray(w * h * 4)
  for (let i = 0; i < w * h; i++) {
    const x = i % w
    fixture.set(
      x === 0 ? [255, 0, 0, 0] : x === 1 ? [255, 0, 0, 90] : x < w / 2 ? [255, 0, 0, 255] : [0, 0, 255, 255],
      4 * i,
    )
  }
  const gold = { ...metal, lighting: defaultLighting('gold') }
  function paint(studio: Studio) {
    const head = header({ ...base, studio, width: 15.24 }, sourceOf('mix.png', '', w, h), w, h)
    const result = fixture.slice()
    rust(engine, head, result, studioBytes(studio))
    const sum = result.reduce((a, v, i) => a + (i % 4 === 3 ? v : 0), 0)
    assert.equal(head[16], Math.floor((sum * 1e6) / (255 * w * h)))
    return result
  }
  const baseGold = paint(gold)
  const mix: NonNullable<Studio['mix']> = [
    { finish: 'puff', strength: 70, scale: 135 },
    { finish: 'glitter', strength: 80, scale: 150 },
    { finish: 'holographic', strength: 60, scale: 90 },
  ]
  const layered = { ...gold, mix }
  const out = paint(layered)
  assert.deepEqual(paint(layered), out)
  assert.notDeepEqual(baseGold, out)
  assert.notDeepEqual(paint({ ...gold, mix: [...mix].reverse() }), out)
  assert.deepEqual(paint({ ...gold, mix: mix.map((p) => ({ ...p, strength: 0 })) }), baseGold)
  assert.deepEqual(paint({ ...layered, hidden: true }), fixture)
  assert.deepEqual(paint({ ...layered, layers: [{ ...metal, finish: 'protect' }] }), fixture)
  assert.deepEqual(paint({ ...gold, layers: [{ ...layered, hidden: true }] }), baseGold)
  for (let i = 0; i < w * h; i++) {
    assert.equal(fixture[4 * i + 3], out[4 * i + 3])
    if (i % w === 0 || i % w >= w / 2)
      assert.deepEqual(out.subarray(4 * i, 4 * i + 4), fixture.subarray(4 * i, 4 * i + 4))
  }
  for (const finish of ['wear', 'cracked'] as const) {
    const eroded = paint({ ...gold, mix: [{ finish, strength: 70, scale: 100 }] })
    let gaps = 0
    for (let i = 3; i < eroded.length; i += 4) {
      assert(eroded[i] <= baseGold[i])
      if (eroded[i] < baseGold[i]) gaps++
      if (eroded[i]) assert.deepEqual(eroded.subarray(i - 3, i), baseGold.subarray(i - 3, i))
    }
    assert(gaps > 0)
  }
  const puff = { finish: 'puff', strength: 75, scale: 100 } as const
  assert.notDeepEqual(paint({ ...gold, strength: 0, mix: [puff] }), fixture)
  assert.deepEqual(paint({ ...gold, strength: 0, mix: [{ ...puff, strength: 0 }] }), fixture)
  assert.notDeepEqual(paint({ ...gold, mix: [puff] }), paint({ ...gold, mix: [{ ...puff, scale: 165 }] }))
  const cracked: Studio = { ...metal, finish: 'cracked', lighting: defaultLighting('cracked'), mix: [puff] }
  assert.notDeepEqual(
    paint(cracked),
    paint({ ...metal, finish: 'cracked', lighting: defaultLighting('cracked') }),
  )
})

test('Studio mixes reject invalid and truncated instructions and leave uncombined bytes alone', () => {
  const gold = { ...metal, lighting: defaultLighting('gold') }
  const extra = { finish: 'glitter', strength: 75, scale: 110 } as const
  for (const mix of [
    [],
    [null],
    [{ ...extra, finish: 'gold' }],
    [extra, extra],
    [{ ...extra, strength: -1 }],
    [{ ...extra, scale: 201 }],
    [{ ...extra, alloy: 1 }],
    [{ ...extra, ignored: true }],
    [{ ...extra, finish: 'protect' }],
    [{ ...extra, finish: 'remove' }],
    ['puff', 'neon', 'glitter', 'wear'].map((finish) => ({ ...extra, finish })),
  ])
    assert.throws(() => studioSettings({ ...gold, mix }), /project/)
  assert.throws(() => studioSettings({ ...metal, mix: [extra] }), /project/)
  const layer = { ...gold, mix: [extra] }
  const bytes = studioBytes(layer)
  assert(bytes)
  assert.deepEqual([...bytes.slice(14, 19)], [1, 9, 75, 110, 0])
  assert.equal(bytes[0], 193)
  assert.equal(studioBytes(gold)?.[0], 129)
  assert.deepEqual(studioBytes({ ...layer, hidden: true }), studioBytes({ ...metal, finish: 'none' }))
  function malformed(ops: Uint8Array<ArrayBuffer>) {
    const head = header({ ...base, studio: layer }, sourceOf('a.svg', '', 4, 2), 4, 2)
    head[29] = ops.length
    assert.throws(() => rust(engine, head, original.slice(), ops))
  }
  for (const [offset, n] of [
    [0, 65],
    [14, 0],
    [14, 4],
    [15, 1],
    [15, 4],
    [15, 63],
    [16, 101],
    [17, 0],
    [18, 1],
  ]) {
    const invalid = bytes.slice()
    invalid[offset] = n
    malformed(invalid)
  }
  for (let i = 14; i < bytes.length; i++) malformed(bytes.slice(0, i))
})
