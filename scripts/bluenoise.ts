// Writes engine/src/bluenoise.bin, the order in which the stochastic screen places its dots.
// Void and cluster (Ulichney, 1993) on a 128 × 128 tile that repeats without a seam.
// The file is committed. Run again only to change the pattern:
// node --import tsx scripts/bluenoise.ts
import { writeFileSync } from 'node:fs'

const N = 128,
  total = N * N,
  sigma = 1.5
const kernel = Float64Array.from({ length: total }, (_, i) => {
  const x = Math.min(i % N, N - (i % N)),
    y = Math.min((i / N) | 0, N - ((i / N) | 0))
  return Math.exp(-(x * x + y * y) / (2 * sigma * sigma))
})
const at = (a: Float64Array | Uint8Array, i: number) => a[i] ?? 0
const energy = new Float64Array(total),
  on = new Uint8Array(total)
function put(p: number, sign: number) {
  on[p] = sign > 0 ? 1 : 0
  const px = p % N,
    py = (p / N) | 0
  for (let y = 0; y < N; y++)
    for (let x = 0; x < N; x++)
      energy[y * N + x] += sign * at(kernel, ((y - py + N) % N) * N + ((x - px + N) % N))
}
// The most crowded dot, or the emptiest gap.
function pick(dots: boolean) {
  let best = -1
  for (let i = 0; i < total; i++)
    if (
      on[i] === +dots &&
      (best < 0 || (dots ? at(energy, i) > at(energy, best) : at(energy, i) < at(energy, best)))
    )
      best = i
  return best
}
let state = 1
const random = () => (state = (state * 48271) % 2147483647) / 2147483647
let count = 0
while (count < total / 10) {
  const p = (random() * total) | 0
  if (!on[p]) put(p, 1), count++
}
for (;;) {
  const from = pick(true)
  put(from, -1)
  const to = pick(false)
  put(to, 1)
  if (from === to) break
}
const ranks = new Uint16Array(total),
  start = on.slice(),
  saved = energy.slice()
for (let n = count - 1; n >= 0; n--) {
  const p = pick(true)
  put(p, -1)
  ranks[p] = n
}
on.set(start)
energy.set(saved)
for (let n = count; n < total; n++) {
  const p = pick(false)
  put(p, 1)
  ranks[p] = n
}
writeFileSync(new URL('../engine/src/bluenoise.bin', import.meta.url), ranks)
