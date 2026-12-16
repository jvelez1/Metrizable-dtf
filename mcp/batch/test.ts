import { strict as assert } from 'node:assert'
import { createHash } from 'node:crypto'
import { spawnSync } from 'node:child_process'
import {
  mkdtempSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
  rmSync,
  readdirSync,
  symlinkSync,
} from 'node:fs'
import { join, resolve } from 'node:path'
import { tmpdir } from 'node:os'
import { PNG } from 'pngjs'
import { png } from '../../src/png'
import { base, header } from '../../src/model'
import type { Settings } from '../../src/model'
import { rust } from '../../src/model'
import { loadEngine, sourceOf } from '../../tests/support'

// What the runner writes into its report for each manifest item.
type Entry = { id: string; w?: number; h?: number; ppm?: number; error?: string }
type Report = { digest: string; cancelled: boolean; items: Entry[] }

const sha = (data: string | Uint8Array) => createHash('sha256').update(data).digest('hex')
const dir = mkdtempSync(join(tmpdir(), 'romy-batch-'))
try {
  const [input, output, control] = ['in', 'out', 'tmp'].map((name) => {
    const path = join(dir, name)
    mkdirSync(path)
    return path
  })
  const svg =
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 2 1"><path fill="red" d="M0 0h1v1H0z"/></svg>'
  const pixels = new Uint8ClampedArray(300 * 150 * 4)
  for (let i = 0; i < 300 * 150; i++)
    if (i % 300 < 150) {
      pixels[4 * i] = 255
      pixels[4 * i + 3] = 255
    }
  const source = png(pixels, 300, 150, 11811)
  const unsafe = svg.replace('<path', '<script/><path')
  const fixtures: [name: string, data: string | Uint8Array][] = [
    ['a.svg', svg],
    ['b.png', source],
    ['x.svg', unsafe],
  ]
  for (const [name, data] of fixtures) writeFileSync(join(input, name), data)
  symlinkSync(join(input, 'a.svg'), join(input, 'link.svg'))
  const defaults: Partial<Settings> = { width: 25.4, screen: true, reduction: 24, angle: 22 }
  // Every later setting that changes these pixels.
  const prepared: Partial<Settings> = { shape: 'stochastic', shadows: 60, highlights: 5, wear: 45, seed: 9, edge: 10, clean: true } // prettier-ignore
  const a = { file: 'a.svg', id: 'vector', sha256: sha(svg) }
  const b = { file: 'b.png', id: 'bitmap', sha256: sha(source) }
  const items: Record<string, unknown>[] = [
    a,
    b,
    { ...a, id: 'variant', settings: { width: 12.7 } },
    { ...a, id: 'prepared', settings: prepared },
    { ...b, id: 'wrong', settings: { width: 12.7 } },
    { ...a, id: 'linked', file: 'link.svg' },
    { ...a, id: 'evil', file: 'x.svg', sha256: sha(unsafe) },
    { ...b, id: 'modified', sha256: sha(svg) },
    { ...a, id: 'empty', settings: { custom: true, color: '#ff0000' } },
  ]
  // Start the runner and check how it exited. Returns the manifest it was given.
  function start(list: Record<string, unknown>[], status: number, digest?: string) {
    const manifest = JSON.stringify({ version: 1, items: list, defaults })
    writeFileSync(join(input, 'manifest.json'), manifest)
    // The path below is the one mcp/src/batch.rs spawns. tsx resolves it to
    // run.mts, so this also proves the Rust launcher contract still holds.
    const result = spawnSync(process.execPath, [
      '--import',
      'tsx',
      'mcp/batch/run.mjs',
      input,
      output,
      resolve('target/release/romy-dtf'),
      control,
      digest ?? sha(manifest),
    ])
    assert.equal(result.stdout.length, 0)
    assert.equal(result.status, status, result.stderr.toString())
    return manifest
  }
  // A refused manifest exits 3 and publishes no report.
  const refuses = (list: Record<string, unknown>[], digest?: string) => start(list, 3, digest)
  function run(list: Record<string, unknown>[], status: number) {
    const manifest = start(list, status)
    const reports = readdirSync(output)
      .filter((name) => name.endsWith('.json'))
      .map((name): Report => JSON.parse(readFileSync(join(output, name), 'utf8')))
    const found = reports.find((r) => r.digest === sha(manifest))
    assert(found, 'the runner must publish a report for this manifest')
    return found
  }
  const r = run(items, 1)
  assert.deepEqual(
    r.items.map((i) => i.error ?? i.w),
    [300, 300, 150, 300, 'png_scale', 'failed', 'unsafe', 'changed', 'empty'],
  )
  const svgOut = readFileSync(join(output, 'vector.png'))
  assert.deepEqual(svgOut, readFileSync(join(output, 'bitmap.png')))
  const engine = await loadEngine()
  const compared: [name: string, settings: Partial<Settings>][] = [
    ['vector', {}],
    ['prepared', prepared],
  ]
  for (const [name, settings] of compared) {
    const head = header(
        { ...base, ...defaults, ...settings },
        sourceOf('fixture.png', '', 300, 150),
        300,
        150,
      ),
      expected = pixels.slice()
    rust(engine, head, expected)
    assert.deepEqual(PNG.sync.read(readFileSync(join(output, name + '.png'))).data, Buffer.from(expected))
  }
  assert.notDeepEqual(readFileSync(join(output, 'prepared.png')), svgOut)
  assert.equal(r.items[0]?.ppm, 11811)
  assert.equal(run([a], 1).items[0]?.error, 'exists')
  assert.deepEqual(readFileSync(join(output, 'vector.png')), svgOut)
  refuses([{ ...a, file: '../a.svg' }])
  refuses([a, a])
  refuses([{ ...a, settings: { shape: 'custom', pattern: '0123abcd' } }])
  refuses([a], '0'.repeat(64))

  // R02: the full 450 × 500 mm press at 300 ppi, its 500 × 450 mm rotation, and the raised ceiling.
  const press = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 9 10"><rect width="9" height="10" fill="#102030"/></svg>' // prettier-ignore
  const rotated = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 9"><rect width="10" height="9" fill="#102030"/></svg>' // prettier-ignore
  writeFileSync(join(input, 'press.svg'), press)
  writeFileSync(join(input, 'rotated.svg'), rotated)
  const pr = run(
    [
      { file: 'press.svg', id: 'press', sha256: sha(press), settings: { width: 450 } },
      { file: 'rotated.svg', id: 'rotated', sha256: sha(rotated), settings: { width: 500 } },
      { file: 'press.svg', id: 'over-ceiling', sha256: sha(press), settings: { width: 1000 } },
    ],
    1,
  )
  assert.deepEqual(
    pr.items.map((i) => i.error ?? [i.w, i.h]),
    [[5315, 5906], [5906, 5315], 'size'], // prettier-ignore
  )
  console.log('PASS full 450 × 500 mm press, its 500 × 450 mm rotation, and rejection past the 40 MP ceiling')

  writeFileSync(join(control, 'cancel'), '')
  assert(run([b], 2).cancelled)
  assert(!readdirSync(output).some((n) => n.endsWith('.part')))
  console.log(
    'PASS headless SVG + PNG match WASM, variants, scale, changed input, unsafe SVG, symlinks, no overwrite, cancellation',
  )
} finally {
  rmSync(dir, { recursive: true, force: true })
}
