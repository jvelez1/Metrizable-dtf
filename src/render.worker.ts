import { svgPixels, withObjects } from './svgPixels'
import { initWasm } from '@resvg/resvg-wasm'
import resvg from '@resvg/resvg-wasm/index_bg.wasm?url&inline'
import core from './engine.wasm?url&inline'
import { draftScale, header, headerBytes, patternBytes, rust } from './model'
import type { Request, Outputs, Engine } from './model'
import { studioBytes } from './studio'
import { png } from './png'

function binary(uri: string) {
  return Uint8Array.from(atob(uri.slice(uri.indexOf(',') + 1)), (c) => c.charCodeAt(0))
}
const engine = WebAssembly.instantiate(binary(core)).then(
  ({ instance }) => instance.exports as unknown as Engine,
)
let ready: Promise<void> | undefined
type Task = Request & { normalized?: string; endpoint?: string }
async function pixels(task: Task, w: number, h: number) {
  if (task.source.type === 'svg') {
    await (ready ??= initWasm(binary(resvg)))
    return svgPixels(task.normalized!,w,h)
  }
  const bitmap = await createImageBitmap(new Blob([task.source.bytes], { type: 'image/png' }), {
    imageOrientation: 'from-image',
  }).catch(() => {
    throw Error('png')
  })
  try {
    // A decoder that disagrees about orientation would stretch the artwork.
    if (bitmap.width !== task.source.width || bitmap.height !== task.source.height) throw Error('png')
    const c = new OffscreenCanvas(w, h)
    const ctx = c.getContext('2d', { willReadFrequently: true, colorSpace: 'srgb' })
    if (!ctx) throw Error('render')
    ctx.imageSmoothingQuality = 'high'
    ctx.drawImage(bitmap, 0, 0, w, h)
    return ctx.getImageData(0, 0, w, h).data
  } finally {
    bitmap.close()
  }
}
async function process(task: Task) {
  const { source, settings, id, mode } = task
  const head = header(settings, source)
  const instance = await engine
  try {
    rust(instance, head)
  } catch (e) {
    // A saved setting can block output even when the artwork itself is readable.
    // Probe the source at bounded size before allowing the editor to replace anything.
    const reason = (e as Error).message
    if (mode !== 'import' || (reason !== 'size' && reason !== 'lpi')) throw e
    await pixels(task, 1, 1)
    self.postMessage({ id, blocked: reason })
    return
  }
  const [tw, th] = head.subarray(12, 14)
  const draft = mode === 'draft' || mode === 'import'
  const scale = draft ? draftScale(tw, th) : 1
  const w = Math.max(1, Math.round(tw * scale)),
    h = Math.max(1, Math.round(th * scale))
  head[10] = w
  head[11] = h
  const rendered = await pixels(task, w, h)
  const prefix=studioBytes(settings.studio,settings.shape==='custom'?patternBytes(task.pattern):undefined)
  const pattern=withObjects(instance,prefix,task.objects,w,h)
  if(settings.studio && task.activeLayer!==undefined)head[30]=(head[30]&~255)|task.activeLayer
  // A separate view-only frame keeps printed pixels, thumbnails and export independent of the overlay.
  let overlay: Uint8ClampedArray<ArrayBuffer> | undefined
  if (task.showMask && settings.studio && mode !== 'export') {
    overlay = rendered.slice()
    const mask = head.slice()
    mask[30] |= 256
    rust(instance, mask, overlay, pattern)
  }
  const before = mode !== 'export' ? rendered.slice() : undefined
  if (task.endpoint && mode === 'export') {
    const body = new Blob([head, ...(pattern ? [pattern] : []), rendered])
    // The service runs one full-size render at a time and answers 503 while another finishes,
    // including one whose export was just cancelled. Wait and repeat, up to about 60 seconds.
    let res: Response
    for (let tries = 0; ; tries++) {
      res = await fetch(task.endpoint + '/api/render', {
        method: 'POST',
        headers: { Authorization: 'Bearer ' + task.token },
        body,
      })
      if (res.status !== 503 || tries >= 120) break
      await new Promise((done) => setTimeout(done, 500))
    }
    if (!res.ok) throw Error(res.status === 401 ? 'auth' : 'render')
    const data = await res.arrayBuffer()
    const start = headerBytes + (pattern?.length ?? 0)
    if (data.byteLength !== start + rendered.byteLength) throw Error('render')
    head.set(new Uint32Array(data, 0, headerBytes / 4))
    rendered.set(new Uint8Array(data, start))
  } else rust(instance, head, rendered, pattern)
  const info: Outputs = {
    id,
    w,
    h,
    tw,
    th,
    inputCoverage: head[15] / 10000,
    coverage: head[16] / 10000,
    visible: head[17],
    partial: head[18],
    selected: head[31],
  }
  if (mode === 'export') {
    if (!head[17]) throw Error('empty')
    info.png = png(rendered, w, h, head[14])
    self.postMessage(info, { transfer: [info.png.buffer] })
  } else {
    info.overlay = overlay
    info.before = before
    info.rendered = rendered
    self.postMessage(info, { transfer: [before!.buffer, rendered.buffer, ...(overlay ? [overlay.buffer] : [])] })
  }
}
self.onmessage = (event: MessageEvent<Task>) => {
  process(event.data).catch((err) =>
    self.postMessage({ id: event.data.id, error: err?.message ?? 'render' }),
  )
}
