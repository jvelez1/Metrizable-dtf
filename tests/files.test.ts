import test from 'node:test'
import assert from 'node:assert/strict'
import { JSDOM } from 'jsdom'
import { load, pack, inspectSvg, inspect } from '../src/files'
import {
  advance,
  confirm,
  header,
  heightMM,
  importWidth,
  unconfirmed,
  added,
  addPattern,
  patternText,
  usedPatterns,
  base,
  check,
  rust,
  shapes,
  finest,
} from '../src/model'
import { loadEngine, sourceOf } from './support'
import { applied, builtin, capture, parse } from '../src/recipes'
import { readFileSync } from 'node:fs'
import { png } from '../src/png'

const { window: w } = new JSDOM('')
Object.assign(globalThis, { DOMParser: w.DOMParser, XMLSerializer: w.XMLSerializer })
const sample = (attrs: string, content = '') =>
  new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg" ' + attrs + '>' + content + '</svg>')
const source = sample(
  'width="10in" height="2.54cm" viewBox="50 100 1000 100"',
  '<path fill="#ace" d="M50 100h100v100Z"/>',
)
test('physical SVG units and viewBox origin survive resizing', async () => {
  const doc = await load('test.svg', source)
  assert.equal(doc.snapshots[0].width, 254)
  assert.equal(heightMM(doc.snapshots[0], doc.source), 25.4)
  assert.equal(heightMM({ ...base, width: 300 }, doc.source), 30)
  assert(inspectSvg(source).normalized.includes('viewBox="50 100 1000 100"'))
  assert.equal(inspectSvg(sample('width="96" height="48"')).mm, 25.4)
  assert.equal(inspectSvg(sample('viewBox="0 0 20 20"')).notes[0], 'scale')
})
test('untrusted SVG is rejected before render', () => {
  for (const payload of [
    '<script/>',
    '<text>Hi</text>',
    '<image href="https://invalid"/>',
    '<path style="fill:url(https://invalid)"/>',
    '<g onload="void 0"/>',
    '<g filter="url(#f)"/>',
    '<g>'.repeat(66) + '</g>'.repeat(66),
  ]) {
    assert.throws(() => inspectSvg(sample('viewBox="0 0 1 1"', payload)))
  }
  assert.throws(() => inspectSvg(sample('viewBox="0 0 -1 1"')))
})
test('portable project round trips original bytes, undo cursor and redo branch, detects tampering', async () => {
  let doc = await load('diseño.svg', source)
  doc = advance(doc, { ...base, width: 12 })
  doc = advance(doc, { ...base, width: 14 })
  doc.cursor = 1
  const bytes = new Uint8Array(await (await pack(doc)).arrayBuffer())
  const again = await load('sample.mdtf', bytes)
  assert.deepEqual(again, doc)
  const branch = advance(again, { ...base, width: 16 })
  assert.deepEqual(
    branch.snapshots.map((s) => s.width),
    [254, 12, 16],
  )
  for (let i = 0; i < 120; i++) doc = advance(doc, { ...base, width: 100 + i })
  assert.equal(doc.snapshots.length, 100)
  bytes[21] ^= 3
  await assert.rejects(load('sample.mdtf', bytes), /damaged/)
  bytes[0] ^= 1
  await assert.rejects(load('sample.mdtf', bytes), /project/)
  await assert.rejects(load('sample.mdtf', new Uint8Array()), /project/)
  // A valid checksum does not make the settings valid.
  const invalid = { ...again, snapshots: [{ ...base, lpi: 999 }], cursor: 0 }
  const sealed = new Uint8Array(await (await pack(invalid)).arrayBuffer())
  await assert.rejects(load('sample.mdtf', sealed), /project/)
})
test('a screen shape is stored only when it is not the circle', async () => {
  const doc = await load('a.svg', source)
  const reopen = async (shape: unknown) => {
    const snapshots = [{ ...base, shape } as typeof base]
    const bytes = new Uint8Array(await (await pack({ ...doc, snapshots })).arrayBuffer())
    return (await load('a.mdtf', bytes)).snapshots[0]
  }
  for (const [i, shape] of shapes.slice(0, -1).entries()) {
    const [saved] = advance(doc, { ...base, shape }, true).snapshots
    assert.equal('shape' in saved, i > 0)
    assert.deepEqual(await reopen(shape), saved)
    assert.equal(header(saved, doc.source)[19], i)
  }
  assert.deepEqual(await reopen(undefined), base) // As written by earlier versions.
  for (const bad of ['star', '', 1, null, 'custom']) await assert.rejects(reopen(bad), /project/)
})
test('later settings are validated, and stored only when they change something', () => {
  assert.equal(JSON.stringify(check({ ...base, ...added })), JSON.stringify(base))
  const all = {
    ...base,
    shape: 'stochastic' as const,
    detail: 50,
    detailWidth: 0.4,
    edge: 20,
    clean: true,
    dot: 0.3,
    wear: 40,
    wearSize: 1.5,
    seed: 9,
    shadows: 60,
    highlights: 0,
  }
  assert.deepEqual(check(all), all)
  const head = header({ ...all, reduction: 24 }, sourceOf('a.svg', '', 10, 10))
  assert.deepEqual([...head.slice(19, 29)], [7, 60, 0, 50, 400, 20, 300, 40, 1500, 9])
  assert.equal(head[6] & 128, 128)
  // Without separate tones the three values are the same.
  const plain = header({ ...base, reduction: 24 }, sourceOf('a.svg', '', 10, 10))
  assert.deepEqual([plain[9], plain[20], plain[21]], [24, 24, 24])
  // Deliberately invalid input: the assertions below prove check() refuses it at runtime.
  for (const bad of [{ shadows: 5 }, { clean: 1 }, { dot: '1' }, { other: 1 }, { wear: null }])
    assert.throws(() => check({ ...base, ...bad } as never), /project/, JSON.stringify(bad))
  for (const bad of [{ dot: 0 }, { dot: NaN }, { wear: 101 }, { seed: 1.5 }, { detailWidth: 3 }, { shadows: -1, highlights: 0 }]) // prettier-ignore
    assert.throws(() => check({ ...base, ...bad }), /range/, JSON.stringify(bad))
})
test('a pattern is stored once, follows undo and is checked on opening', async () => {
  const doc = await load('a.svg', source)
  const tile = (n: number) =>
    patternText(Uint8Array.from({ length: 4096 }, (_, i) => ((i % 64) * 3 + n) % 256))
  let [edited, key] = addPattern(doc, tile(0))
  for (const lpi of [10, 12, 14]) edited = advance(edited, { ...base, shape: 'custom', pattern: key, lpi })
  const [unused] = addPattern(edited, tile(1))
  const bytes = new Uint8Array(await (await pack(unused)).arrayBuffer())
  assert.deepEqual(await load('a.mdtf', bytes), { ...edited, patterns: { [key]: tile(0) } })
  assert.equal(new TextDecoder().decode(bytes).split(tile(0)).length, 2)
  assert(!(await (await pack(doc)).text()).includes('patterns')) // Same file as before this field.
  for (const patterns of [undefined, {}, { [key]: 'AAAA' }, { [key]: 5 }, { [key]: '*' }]) {
    const broken = new Uint8Array(await (await pack({ ...edited, patterns: patterns as never })).arrayBuffer())
    await assert.rejects(load('a.mdtf', broken), /project/)
  }
  let full = edited
  for (let n = 1; n < 8; n++) {
    const [next, pattern] = addPattern(full, tile(n))
    full = advance(next, { ...base, shape: 'custom', pattern })
  }
  assert.throws(() => addPattern(full, tile(9)), /patterns/)
  assert.equal(addPattern(full, tile(3))[1], full.snapshots[6].pattern)
  // A new edit drops the undone steps, so their patterns do not count. Until then they stay.
  const undone = { ...full, cursor: full.cursor - 1 }
  const [room, ninth] = addPattern(undone, tile(9))
  assert(room.patterns![full.snapshots.at(-1)!.pattern!])
  const edit = advance(room, { ...base, shape: 'custom', pattern: ninth })
  assert.equal(Object.keys(usedPatterns(edit)!).length, 8)
  // The same for the oldest step of a full history.
  let old = advance(doc, { ...base, shape: 'custom', pattern: key })
  old = { ...full, snapshots: [old.snapshots[1], ...Array(92).fill(base), ...full.snapshots.slice(-7)], cursor: 99 }
  assert.equal(old.snapshots.length, 100)
  assert.equal(Object.keys(usedPatterns(old)!).length, 8)
  addPattern(old, tile(9))
  // The largest allowed content still opens.
  while (full.snapshots.length < 100)
    full = advance(full, {
      ...full.snapshots.at(-1)!,
      ...{ width: 1000.001 + full.snapshots.length, detailWidth: 0.333, dot: 0.333, wear: 33, wearSize: 13.3 },
      ...{ seed: 9999, edge: 33, detail: 33, clean: true, shadows: 33, highlights: 33 },
    })
  const large = new Uint8Array(await (await pack(full)).arrayBuffer())
  assert.deepEqual(await load('a.mdtf', large), full)
})
test('recipes keep the print size, carry their pattern and reject foreign data', () => {
  const current = { ...base, width: 91, ppi: 240, shape: 'custom' as const, pattern: '0123abcd', wear: 20 }
  const grey = patternText(new Uint8Array(4096))
  const own = capture('Mine', current, { '0123abcd': grey })
  assert.equal(own.pattern, grey)
  assert(!('width' in own.settings) && !('ppi' in own.settings))
  assert.deepEqual(parse(JSON.stringify([own])), [own])
  for (const recipe of [own, ...builtin]) {
    const after = applied(recipe, { ...base, width: 50, ppi: 300, edge: 70 })
    assert.deepEqual([after.width, after.ppi], [50, 300])
    if (recipe.name !== 'Logo on white') assert.equal(after.edge, undefined)
  }
  for (const bad of [
    '',
    '{}',
    '[1]',
    '[null]',
    JSON.stringify([{ ...own, name: ' ' }]),
    // Incomplete recipes would replace a good one with defaults.
    JSON.stringify([{ name: 'a' }]),
    JSON.stringify([{ name: 'a', settings: {} }]),
    JSON.stringify([{ name: 'a', settings: null }]),
    JSON.stringify([{ name: 'a', settings: { screen: true, lpi: 30 } }]),
    JSON.stringify([{ ...own, pattern: undefined }]),
    JSON.stringify([{ name: 'a', settings: { lpi: 999 } }]),
    JSON.stringify([{ name: 'a', settings: { other: 1 } }]),
  ])
    assert.throws(() => parse(bad), /recipes/, bad)
})
test('imported width outlives the history and an inferred size can be confirmed', async () => {
  let doc = await load('pixels.svg', sample('width="960" height="480"'))
  assert.equal(doc.snapshots[0].width, 254)
  assert(unconfirmed(doc))
  const edited = advance(doc, { ...base, width: 200 })
  assert(!unconfirmed(edited))
  assert(unconfirmed({ ...edited, cursor: 0 }))
  const reopen = async (d: typeof doc) =>
    load('a.mdtf', new Uint8Array(await (await pack(d)).arrayBuffer()))
  assert(unconfirmed(await reopen(doc)))
  assert(!(await (await pack(doc)).text()).includes('confirmed')) // Same file as before this field.
  // Projects saved before the confirmation became an undo step.
  const old = await reopen({ ...doc, confirmed: true as unknown as number })
  assert.deepEqual(old, { ...doc, confirmed: 0 })
  assert(!unconfirmed(old) && !unconfirmed(await reopen(old)))
  for (const bad of [1, -1, 0.5, 'a', null])
    await assert.rejects(reopen({ ...doc, confirmed: bad as number }), /project/)
  for (let i = 0; i < 120; i++) doc = advance(doc, { ...base, width: 100 + i })
  assert.equal(doc.snapshots[0].width, 120)
  assert.equal(importWidth((await reopen(doc)).source), 254)
})
test('PNG header physics, malformed streams and oversize inputs', () => {
  const b = png(new Uint8ClampedArray(400 * 2 * 4), 400, 2, 10000)
  assert.throws(() => inspect('extreme.png', b), /size/)
  const valid = png(new Uint8ClampedArray(400 * 200 * 4), 400, 200, 10000)
  assert.equal(inspect('400.png', valid).mm, 40)
  assert.throws(() => inspect('missing-end.png', valid.slice(0, -12)), /png/)
  new DataView(valid.buffer).setUint32(16, 100000000)
  assert.throws(() => inspect('oversize.png', valid), /size/)
})
test('actual WASM gives the expected full size and blocks invalid screen pitch', async () => {
  const engine = await loadEngine()
  const d = inspect('test.svg', source)
  const h = header({ ...base, width: 254 }, d)
  rust(engine, h)
  assert.deepEqual([...h.slice(12, 15)], [3000, 300, 11811])
  assert.throws(() => rust(engine, header({ ...base, lpi: 150, screen: true }, d)), /lpi/)
  assert.throws(() => rust(engine, header({ ...base, width: 2000, ppi: 1200 }, d)), /size/)
})
test('thinnest ink and gap match what the engine draws', async () => {
  const engine = await loadEngine()
  // One 300 px cell per inch, sampled along a line through it. Steps are in pixels.
  const size = 600
  const run = (shape: (typeof shapes)[number], reduction: number, dx: number, dy: number, gap: boolean) => {
    const settings = { ...base, width: 50.8, lpi: 1, angle: 0, screen: true, smooth: false, shape, reduction }
    const px = new Uint8ClampedArray(size * size * 4).fill(255)
    rust(engine, header(settings, sourceOf('cell.svg', '', size, size), size, size), px)
    let [x, y] = gap && shape !== 'square' && shape !== 'ellipse' ? [300, 300] : [150, 150]
    const ink = () => px[(y * size + x) * 4 + 3] > 0
    while (gap && ink()) [x, y] = [x + dx, y + dy]
    if (gap) while (!ink()) [x, y] = [x - dx, y - dy]
    if (gap) [x, y] = [x + dx, y + dy]
    else while (ink()) [x, y] = [x - dx, y - dy]
    if (!gap) [x, y] = [x + dx, y + dy]
    let n = 0
    for (; ink() !== gap; n++) [x, y] = [x + dx, y + dy]
    return [(n * Math.hypot(dx, dy)) / 300, finest(settings)[+gap] / 25.4]
  }
  for (const reduction of [24, 40, 60])
    for (const [shape, dx, dy, gap] of [
      ['circle', 1, 0, false],
      ['circle', 1, 1, true],
      ['square', 1, 0, false],
      ['square', 1, 0, true],
      ['diamond', 1, 1, false],
      ['diamond', 1, 1, true],
      ['ellipse', 0, 1, false],
      ['ellipse', 0, 1, true],
      ['lines', 0, 1, false],
      ['lines', 0, 1, true],
      ['crosshatch', 1, 0, true],
    ] as const) {
      // A diamond that already joins its neighbors has no end in this direction.
      if (!gap && reduction < 50 && shape === 'diamond') continue
      const [drawn, told] = run(shape, reduction, dx, dy, gap)
      assert(Math.abs(drawn - told) < 0.012, `${shape} ${reduction}% ${gap}: ${drawn} ${told}`)
    }
})
test('partially transparent color from resvg is straightened exactly once', async () => {
  const { initWasm, Resvg } = await import('@resvg/resvg-wasm')
  await initWasm(readFileSync('node_modules/@resvg/resvg-wasm/index_bg.wasm'))
  const r = new Resvg(
    sample('width="1" height="1"', '<rect width="1" height="1" fill="#804020" opacity="0.5"/>'),
  )
  const img = r.render()
  assert.deepEqual([...img.pixels], [64, 32, 16, 128])
  img.free()
  r.free()
})
test('confirming an inferred size is an undo step', async () => {
  const doc = await load('pixels.svg', sample('width="960" height="480"'))
  const yes = confirm(doc)
  assert.deepEqual([yes.cursor, yes.snapshots.length, yes.snapshots[1].width], [1, 2, 254])
  assert(!unconfirmed(yes))
  const undone = { ...yes, cursor: 0 }
  assert(unconfirmed(undone))
  // Undo and redo survive saving at either step.
  for (const d of [yes, undone]) {
    const bytes = new Uint8Array(await (await pack(d)).arrayBuffer())
    const size = new DataView(bytes.buffer).getUint32(6)
    const meta = JSON.parse(new TextDecoder().decode(bytes.subarray(10, 10 + size)))
    assert.equal(meta.confirmed, d.cursor === 1) // v1 readers require a boolean.
    assert.equal(meta.confirmationStep, 1)
    const again = await load('a.mdtf', bytes)
    assert.deepEqual(again, d)
    assert(unconfirmed({ ...again, cursor: 0 }) && !unconfirmed({ ...again, cursor: 1 }))
  }
  // An edit after undoing drops the confirmation with the rest of the redo steps.
  const other = advance(undone, { ...undone.snapshots[0], black: true })
  assert(!('confirmed' in other))
  assert(unconfirmed(other))
  // Later edits keep it, also once the history has dropped the step.
  let long = yes
  for (let i = 0; i < 98; i++) long = advance(long, { ...long.snapshots[0], tolerance: i })
  assert(unconfirmed({ ...long, cursor: 0 }) && !unconfirmed({ ...long, cursor: 1 }))
  for (let i = 0; i < 20; i++) long = advance(long, { ...long.snapshots[0], lpi: 40 + i })
  assert.deepEqual([long.snapshots.length, long.confirmed], [100, 0])
  assert(!unconfirmed({ ...long, cursor: 0 }))
})

test('garment placement survives portable history and never enters a print command or recipe', async () => {
  const { crew } = await import('../src/garment')
  const original = await load('shirt.svg', source)
  const first = original.snapshots[0]
  const garment = { ...crew, offset: -30, below: 100, color: '#ffffff' }
  const saved = advance(original, { ...first, garment })
  const bytes = new Uint8Array(await (await pack(saved)).arrayBuffer())
  const reopened = await load('placed.mdtf', bytes)
  assert.equal(reopened.cursor, 1)
  assert.equal(reopened.snapshots[0].garment, undefined)
  const next = reopened.snapshots[1]
  assert.deepEqual(next.garment, garment)
  assert.deepEqual(header(next, reopened.source), header(first, original.source))
  const recipe = capture('Test', next)
  assert(!('garment' in recipe.settings))
  assert.deepEqual(applied(recipe, next).garment, garment)
  for (const patch of [{ size: '3XL' }, {zone:'waist'}, {model:'other'}, {saved:{back:{width:42}}}, { offset: NaN }, { below: 951 }, { chest: 0 }, { url: 'https://test.invalid' }, {color:'black'}]) {
    assert.throws(() => check({ ...first, garment: Object.assign({}, garment, patch) }), /project/)
  }
})

test('all garment templates preserve named zones and legacy fronts across portable copies', async () => {
  const { crew, garmentSettings, models, measures, sizes, zones, switchZone, areas, placements } = await import('../src/garment')
  const { zone, backDrop, ...old } = crew
  assert.deepEqual(garmentSettings(old), crew)
  for (const model of models) {
    for (const size of sizes) {
      let g = { ...crew, model, size, ...measures(model, size) }
      let width = 280
      for (const target of zones.slice(1)) {
        const next = switchZone(g, width, target, 280)
        g = garmentSettings(next.garment)
        width = next.width
      }
      const original = await load('shirt.svg', source)
      const doc = advance(original, { ...base, width, garment: g })
      const bytes = new Uint8Array(await (await pack(doc)).arrayBuffer())
      const restored = await load('placed.mdtf', bytes)
      const active = restored.snapshots[restored.cursor]
      assert.deepEqual(active.garment, g)
      assert.equal(active.garment.zone, 'back-hem')
      assert.deepEqual(areas(active.garment),zones)
      assert.deepEqual(placements(active.garment,width).map(p=>p.zone),['back','back-hem'])
      const {included,...single}=active.garment
      assert.deepEqual(areas(garmentSettings(single)),['back-hem'])
      for(const invalid of [['back-hem'], ['front','front'],['other'], true, []]) {
        assert.throws(()=>garmentSettings({...single,included:invalid}),/project/)
      }
      assert.throws(()=>garmentSettings({...crew,included:['back']}),/project/)
      assert.equal(switchZone(active.garment, active.width, 'front', width).width, 280)
    }
  }
})

test('mixed garment keeps one independent checked copy across two areas, history and relocation',async()=>{
  const {copyPrint}=await import('../src/files')
  const {crew,assignArt,switchZone}=await import('../src/garment')
  const d=await load('main.svg',source)
  const other=await load('sleeve.svg',sample('width="55mm" height="33mm"'))
  const {key,print}=await copyPrint(advance(other,{...base,garment:crew,screen:true}))
  assert.equal(print.snapshots.length,1)
  assert.equal(print.snapshots[0].garment,undefined)
  const back=assignArt(switchZone(crew,280,'back',280).garment,220,key)
  const garment=assignArt(switchZone(back,220,'left',280).garment,53,key)
  const mixed=advance({...d,prints:{[key]:print}},{...base,garment})
  const bytes=new Uint8Array(await(await pack(mixed)).arrayBuffer())
  const again=await load('combo.mdtf',bytes)
  assert.deepEqual(again,mixed)
  assert.equal(again.prints?.[key].snapshots[0].screen,true)
  assert.deepEqual(header(again.snapshots[1],again.source),header(base,d.source))
  const branch=advance({...again,cursor:0},{...base,width:202})
  assert.equal(branch.prints,undefined)
  await assert.rejects(pack({...mixed,prints:{}}),/project/)
  const broken=bytes.slice()
  broken.fill(255,broken.length-36,broken.length-32)
  broken.set(new Uint8Array(await crypto.subtle.digest('SHA-256',broken.slice(0,-32))),broken.length-32)
  await assert.rejects(load('combo.mdtf',broken),/project/)
})
