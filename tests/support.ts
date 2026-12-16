import { readFileSync } from 'node:fs'
import assert from 'node:assert/strict'
import type { Engine, Source } from '../src/model'

// A WebAssembly instance exports values the type system cannot describe. Check
// the three members the engine contract needs once, here, rather than asserting
// the shape at every call site.
export async function loadEngine(path = 'src/engine.wasm'): Promise<Engine> {
  const { instance } = await WebAssembly.instantiate(readFileSync(path))
  const { memory, reserve, process } = instance.exports
  assert(memory instanceof WebAssembly.Memory, path + ' must export memory')
  assert(typeof reserve === 'function', path + ' must export reserve')
  assert(typeof process === 'function', path + ' must export process')
  return { memory, reserve: reserve as Engine['reserve'], process: process as Engine['process'] }
}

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
