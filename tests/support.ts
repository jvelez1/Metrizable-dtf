import type { Source } from '../src/model'
export { loadEngine } from '../scripts/load-engine'

// header(), pack() and the checks read only the name, the bytes and the pixel
// size of a source, so a fixture supplies those and leaves the rest neutral.
export function sourceOf(
  name: string,
  bytes: string | Uint8Array = new Uint8Array(),
  width = 0,
  height = 0,
): Source {
  return {
    name,
    type: name.toLowerCase().endsWith('.png') ? 'png' : 'svg',
    bytes: typeof bytes === 'string' ? new TextEncoder().encode(bytes) : new Uint8Array(bytes),
    width,
    height,
    mm: 0,
    notes: [],
  }
}
