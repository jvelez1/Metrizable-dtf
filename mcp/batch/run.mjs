// Runs in a separate offline image. The operator fixes every input, setting
// and output name before the client starts. No project volume is accessible.
import { spawnSync } from 'node:child_process'
import { createHash, randomUUID } from 'node:crypto'
import {
  constants,
  closeSync,
  openSync,
  fstatSync,
  readSync,
  writeFileSync,
  fsyncSync,
  linkSync,
  unlinkSync,
  existsSync,
  renameSync,
} from 'node:fs'
import { join } from 'node:path'
import { createRequire } from 'node:module'
import { JSDOM } from 'jsdom'
import { PNG } from 'pngjs'
import { initWasm } from '@resvg/resvg-wasm'
import { inspect, inspectSvg } from '../../src/files.ts'
import { check, base, full, header, headerBytes, MAX_INPUT } from '../../src/model.ts'
import { png } from '../../src/png.ts'
import { checks } from '../../src/checks.ts'
import { svgPixels } from '../../src/svgPixels.ts'

const sha = (bytes) => createHash('sha256').update(bytes).digest('hex')
function read(path, limit) {
  const fd = openSync(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK)
  try {
    const stat = fstatSync(fd)
    if (!stat.isFile() || stat.size < 1 || stat.size > limit) throw Error('size')
    const bytes = new Uint8Array(stat.size)
    let pos = 0
    while (pos < bytes.length) {
      const n = readSync(fd, bytes, pos, bytes.length - pos, null)
      if (!n) throw Error('file')
      pos += n
    }
    return bytes
  } finally {
    closeSync(fd)
  }
}
function keys(obj, allowed) {
  if (
    !obj ||
    typeof obj !== 'object' ||
    Array.isArray(obj) ||
    Object.keys(obj).some((k) => !allowed.includes(k))
  )
    throw Error('manifest')
}
function recipe(input, digest) {
  const data = read(join(input, 'manifest.json'), 65536)
  if (sha(data) !== digest) throw Error('manifest')
  const m = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(data))
  keys(m, ['version', 'items', 'defaults'])
  if (m.version !== 1 || !Array.isArray(m.items) || !m.items.length || m.items.length > 20)
    throw Error('manifest')
  const props = Object.keys(full(base))
  if (m.defaults !== undefined) keys(m.defaults, props)
  const ids = new Set()
  return m.items.map((item) => {
    keys(item, ['id', 'file', 'sha256', 'settings'])
    if (
      typeof item.id !== 'string' ||
      !/^[a-z0-9][a-z0-9_-]{0,47}$/.test(item.id) ||
      ids.has(item.id) ||
      typeof item.file !== 'string' ||
      !/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,80}\.(png|svg)$/i.test(item.file) ||
      typeof item.sha256 !== 'string' ||
      !/^[0-9a-f]{64}$/.test(item.sha256)
    )
      throw Error('manifest')
    ids.add(item.id)
    if (item.settings !== undefined) keys(item.settings, props)
    const settings = { ...m.defaults, ...item.settings }
    if (
      !Object.hasOwn(settings, 'width') ||
      Math.abs(settings.width * 1000 - Math.round(settings.width * 1000)) > 1e-6
    )
      throw Error('manifest')
    // The manifest has no place for the image of a custom shape.
    if (settings.shape === 'custom' || settings.pattern) throw Error('manifest')
    return { ...item, settings: check({ ...base, ...settings }) }
  })
}
function render(engine, head, pixels) {
  const cmd = Buffer.from(head.buffer)
  const input = pixels
    ? Buffer.concat([cmd, Buffer.from(pixels.buffer, pixels.byteOffset, pixels.length)])
    : cmd
  const p = spawnSync(engine, ['batch-render'], { input, maxBuffer: input.length + 65536, timeout: 60000 })
  if (p.status !== 0 || p.stdout?.length !== input.length)
    throw Error({ 11: 'range', 12: 'lpi', 13: 'size' }[p.status] ?? 'render')
  head.set(new Uint32Array(p.stdout.buffer, p.stdout.byteOffset, head.length))
  if (pixels) pixels.set(p.stdout.subarray(headerBytes))
}
// PNG v1 is deliberately 1:1. Canvas downsampling and profile conversion
// vary by browser. Reject these until a shared resampler is qualified.
function rgba(source, w, h) {
  if (source.width !== w || source.height !== h) throw Error('png_scale')
  const buf = Buffer.from(source.bytes)
  if (buf[24] !== 8 || ![2, 6].includes(buf[25]) || buf[28]) throw Error('png_format')
  for (let i = 8; i + 12 <= buf.length;) {
    const type = buf.toString('ascii', i + 4, i + 8)
    if (!['IHDR', 'IDAT', 'IEND', 'pHYs', 'sRGB', 'tEXt', 'iTXt', 'tIME'].includes(type))
      throw Error('png_metadata')
    i += 12 + buf.readUInt32BE(i)
    if (type === 'IEND') break
  }
  const decoded = PNG.sync.read(buf, { checkCRC: true })
  if (decoded.width !== w || decoded.height !== h) throw Error('png')
  return new Uint8ClampedArray(decoded.data)
}
// Publish a completed file without ever replacing another operator's work.
function publish(output, name, data) {
  const tmp = join(output, '.romy-' + randomUUID() + '.part')
  const fd = openSync(tmp, 'wx', 0o600)
  try {
    try {
      writeFileSync(fd, data)
      fsyncSync(fd)
    } finally {
      closeSync(fd)
    }
    linkSync(tmp, join(output, name))
  } finally {
    unlinkSync(tmp)
  }
}
async function run(input, output, engine, control, digest) {
  const items = recipe(input, digest)
  const { DOMParser, XMLSerializer } = new JSDOM('').window
  Object.assign(globalThis, { DOMParser, XMLSerializer })
  const require = createRequire(import.meta.url)
  await initWasm(read(require.resolve('@resvg/resvg-wasm/index_bg.wasm'), 8000000))
  const report = { version: 1, digest, items: [], cancelled: false }
  const cancelled = () => existsSync(join(control, 'cancel'))
  const progress = () => {
    const failed = report.items.filter((x) => x.error).length
    writeFileSync(join(control, 'next'), [items.length, report.items.length, failed].join(' '))
    renameSync(join(control, 'next'), join(control, 'progress'))
  }
  progress()
  for (const item of items) {
    if (cancelled()) {
      report.cancelled = true
      break
    }
    const { id, file, settings } = item
    try {
      const data = read(join(input, file), MAX_INPUT)
      if (sha(data) !== item.sha256) throw Error('changed')
      const source = inspect(file, data)
      if (!file.toLowerCase().endsWith('.' + source.type)) throw Error('format')
      const head = header(settings, source)
      render(engine, head)
      const [w, h] = head.subarray(12, 14)
      if (w * h > 12000000) throw Error('size')
      const pixels = source.type === 'svg' ? svgPixels(inspectSvg(data).normalized, w, h) : rgba(source, w, h)
      if (cancelled()) {
        report.cancelled = true
        break
      }
      head[10] = w
      head[11] = h
      render(engine, head, pixels)
      if (!head[17]) throw Error('empty')
      const bytes = png(pixels, w, h, head[14])
      const warnings = checks({ source, snapshots: [settings], cursor: 0, confirmed: 0 }, settings, {
        w,
        h,
        visible: head[17],
        partial: head[18],
      })
      if (cancelled()) {
        report.cancelled = true
        break
      }
      publish(output, id + '.png', bytes)
      report.items.push({ id, w, h, ppm: head[14], warnings, sha256: sha(bytes) })
    } catch (e) {
      const known = [
        'size',
        'file',
        'changed',
        'format',
        'unsafe',
        'entity',
        'svg',
        'text',
        'unsupported',
        'png',
        'png_metadata',
        'png_scale',
        'png_format',
        'render',
        'range',
        'lpi',
        'empty',
      ]
      report.items.push({
        id,
        error: e.code === 'EEXIST' ? 'exists' : known.includes(e.message) ? e.message : 'failed',
      })
    }
    progress()
  }
  publish(output, 'report-' + randomUUID() + '.json', JSON.stringify(report, null, 2))
  return report.cancelled ? 2 : report.items.some((i) => i.error) ? 1 : 0
}

const args = process.argv.slice(2)
try {
  if (args.length !== 5) throw Error('arguments')
  process.exitCode = await run(...args)
} catch {
  process.exitCode = 3
}
