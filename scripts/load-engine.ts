import { readFileSync } from 'node:fs'
import assert from 'node:assert/strict'
import type { Engine } from '../src/model'

// A WebAssembly instance exports values the type system cannot describe. Check
// the members the engine contract needs once, here, rather than asserting
// the shape at every call site.
export async function loadEngine(path = 'src/engine.wasm'): Promise<Engine> {
  const { instance } = await WebAssembly.instantiate(readFileSync(path))
  const { memory, reserve, process, object_bit } = instance.exports
  assert(memory instanceof WebAssembly.Memory, path + ' must export memory')
  assert(typeof reserve === 'function', path + ' must export reserve')
  assert(typeof process === 'function', path + ' must export process')
  assert(typeof object_bit === 'function')
  return {
    memory,
    object_bit: object_bit as Engine['object_bit'],
    reserve: reserve as Engine['reserve'],
    process: process as Engine['process'],
  }
}
