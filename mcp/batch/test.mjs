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
import { png } from '../../src/png.ts'
import { base, header, rust } from '../../src/model.ts'
const sha = (data) => createHash('sha256').update(data).digest('hex')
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
  for (const [name, data] of [
    ['a.svg', svg],
    ['b.png', source],
    ['x.svg', unsafe],
  ])
    writeFileSync(join(input, name), data)
  symlinkSync(join(input, 'a.svg'), join(input, 'link.svg'))
  const defaults = { width: 25.4, screen: true, reduction: 24, angle: 22 }
  // Every later setting that changes these pixels.
  const prepared = { shape: 'stochastic', shadows: 60, highlights: 5, wear: 45, seed: 9, edge: 10, clean: true }
  const a = { file: 'a.svg', id: 'vector', sha256: sha(svg) }
  const b = { file: 'b.png', id: 'bitmap', sha256: sha(source) }
  const items = [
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
  function run(list, status, digest) {
    const manifest = JSON.stringify({ version: 1, items: list, defaults })
    writeFileSync(join(input, 'manifest.json'), manifest)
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
    if (status === 3) return
    const reports = readdirSync(output)
      .filter((name) => name.endsWith('.json'))
      .map((name) => JSON.parse(readFileSync(join(output, name))))
    return reports.find((r) => r.digest === sha(manifest))
  }
  const r = run(items, 1)
  assert.deepEqual(
    r.items.map((i) => i.error ?? i.w),
    [300, 300, 150, 300, 'png_scale', 'failed', 'unsafe', 'changed', 'empty'],
  )
  const svgOut = readFileSync(join(output, 'vector.png'))
  assert.deepEqual(svgOut, readFileSync(join(output, 'bitmap.png')))
  const wasm = await WebAssembly.instantiate(readFileSync('src/engine.wasm'))
  for (const [name, settings] of [
    ['vector', {}],
    ['prepared', prepared],
  ]) {
    const head = header({ ...base, ...defaults, ...settings }, { width: 300, height: 150 }, 300, 150),
      expected = pixels.slice()
    rust(wasm.instance.exports, head, expected)
    assert.deepEqual(PNG.sync.read(readFileSync(join(output, name + '.png'))).data, Buffer.from(expected))
  }
  assert.notDeepEqual(readFileSync(join(output, 'prepared.png')), svgOut)
  assert.equal(r.items[0].ppm, 11811)
  assert.equal(run([a], 1).items[0].error, 'exists')
  assert.deepEqual(readFileSync(join(output, 'vector.png')), svgOut)
  run([{ ...a, file: '../a.svg' }], 3)
  run([a, a], 3)
  run([{ ...a, settings: { shape: 'custom', pattern: '0123abcd' } }], 3)
  run([a], 3, '0'.repeat(64))
  writeFileSync(join(control, 'cancel'), '')
  assert(run([b], 2).cancelled)
  assert(!readdirSync(output).some((n) => n.endsWith('.part')))
  console.log(
    'PASS headless SVG + PNG match WASM, variants, scale, changed input, unsafe SVG, symlinks, no overwrite, cancellation',
  )
} finally {
  rmSync(dir, { recursive: true, force: true })
}
