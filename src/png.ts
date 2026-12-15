import { zlibSync } from 'fflate'
const crcTable = Uint32Array.from({ length: 256 }, (_, c) => {
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
  return c
})
function chunk(name: string, data: Uint8Array) {
  const block = new Uint8Array(12 + data.length),
    v = new DataView(block.buffer)
  v.setUint32(0, data.length)
  block.set(new TextEncoder().encode(name), 4)
  block.set(data, 8)
  let c = -1
  for (let i = 4; i < block.length - 4; i++) c = crcTable[(c ^ block[i]) & 255] ^ (c >>> 8)
  v.setUint32(block.length - 4, c ^ -1)
  return block
}
export function png(rgba: Uint8ClampedArray, w: number, h: number, ppm: number) {
  const ihdr = new Uint8Array(13),
    info = new DataView(ihdr.buffer)
  info.setUint32(0, w)
  info.setUint32(4, h)
  ihdr[8] = 8
  ihdr[9] = 6
  const phys = new Uint8Array(9),
    density = new DataView(phys.buffer)
  density.setUint32(0, ppm)
  density.setUint32(4, ppm)
  phys[8] = 1
  const lines = new Uint8Array((w * 4 + 1) * h)
  for (let y = 0; y < h; y++) lines.set(rgba.subarray(y * w * 4, (y + 1) * w * 4), y * (w * 4 + 1) + 1)
  const blocks = [
    new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', ihdr),
    chunk('sRGB', new Uint8Array([0])),
    chunk('pHYs', phys),
    chunk('IDAT', zlibSync(lines, { level: 5 })),
    chunk('IEND', new Uint8Array()),
  ]
  const out = new Uint8Array(blocks.reduce((sum, b) => sum + b.length, 0))
  let at = 0
  for (const b of blocks) {
    out.set(b, at)
    at += b.length
  }
  return out
}
