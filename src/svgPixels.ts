import { Resvg } from '@resvg/resvg-wasm'
export function svgPixels(normalized: string, w: number, h: number) {
  const svg = normalized.replace(/^<[^\s/>]+/, '$& width="' + w + '" height="' + h + '"')
  const r = new Resvg(svg, { font: { loadSystemFonts: false } })
  try {
    if (r.width !== w || r.height !== h) throw Error('svg')
    const img = r.render()
    try {
      const data = new Uint8ClampedArray(img.pixels)
      for (let i = 3; i < data.length; i += 4) {
        const a = data[i]
        if (a > 0 && a < 255) for (let k = i - 3; k < i; k++) data[k] = (data[k] * 255) / a
      }
      return data
    } finally {
      img.free()
    }
  } finally {
    r.free()
  }
}

// Combine the compact layer instructions with geometry rasterized by resvg.
export function withObjects(
  engine: import('./model').Engine,
  prefix: Uint8Array<ArrayBuffer> | undefined,
  shapes: string[] | undefined,
  w: number,
  h: number,
) {
  if (!shapes?.length) return prefix
  if (!prefix || shapes.length > 8) throw Error('project')
  const n = w * h,
    offset = prefix.length
  const result = new Uint8Array(offset + n)
  result.set(prefix)
  // Pad tiny object frames to the minimum header allocation.
  const stride = Math.max(26, n)
  const start = engine.reserve(5 * stride)
  if (!start) throw Error('size')
  const memory = new Uint8Array(engine.memory.buffer, start, 5 * stride)
  memory.fill(0)
  shapes.forEach((shape, i) => {
    memory.set(svgPixels(shape, w, h), stride)
    if (engine.object_bit(i)) throw Error('render')
  })
  result.set(memory.subarray(0, n), offset)
  return result
}
