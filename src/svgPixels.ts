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
