// Insert a small metadata chunk after IHDR by default. Keep browser fixtures
// runnable on Node versions that predate zlib.crc32.
export function insertChunk(
  file: Uint8Array,
  type: string,
  data: ArrayLike<number>,
  at = 33,
): Buffer<ArrayBuffer> {
  const block = Buffer.alloc(12 + data.length)
  block.writeUInt32BE(data.length)
  block.write(type, 4, 4, 'ascii')
  block.set(data, 8)
  let crc = -1
  for (const byte of block.subarray(4, -4)) {
    crc ^= byte
    for (let bit = 0; bit < 8; bit++) crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0)
  }
  block.writeUInt32BE(~crc >>> 0, block.length - 4)
  return Buffer.concat([file.subarray(0, at), block, file.subarray(at)])
}
