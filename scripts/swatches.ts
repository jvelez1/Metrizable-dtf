// Build these from a small, fixed vector at installation time. The editor
// does not need another worker or a request for each card.
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { initWasm } from '@resvg/resvg-wasm'
import { base, header, rust, type Source } from '../src/model'
import { svgPixels } from '../src/svgPixels'
import { finishes, studioBytes, whole, goldStyles, defaultLighting, hasFinish } from '../src/studio'
import { png } from '../src/png'
import { loadEngine } from './load-engine'

const mark =
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 128 84">' +
  '<path fill="#ed6961" fill-rule="evenodd" d="M37 5H84Q111 5 106 29Q103 46 86 51L100 79H71L60 55H51L46 79H20ZM59 22L55 38H70Q79 38 81 30Q83 22 74 22Z"/></svg>'

export async function swatches() {
  const engine = await loadEngine()
  const require = createRequire(import.meta.url)
  await initWasm(readFileSync(require.resolve('@resvg/resvg-wasm/index_bg.wasm')))
  const width = 128,
    height = 84
  const source: Source = {
    name: 'R.svg',
    width,
    height,
    type: 'svg',
    mm: 0,
    notes: [],
    bytes: new Uint8Array(),
  }
  const original = svgPixels(mark, width, height)
  const images: Record<string, string> = {}
  for (const finish of finishes) {
    if (finish === 'protect' || finish === 'remove') continue
    for (let alloy = 0; alloy < (finish === 'gold' ? goldStyles.length : 1); alloy++) {
      const studio = {
        ...whole(),
        finish,
        ...(hasFinish(finish) && { lighting: { ...defaultLighting(finish), alloy } }),
        strength: finish === 'wear' ? 45 : 100,
      }
      const head = header({ ...base, width: 12, studio }, source, width, height)
      const pixels = original.slice()
      rust(engine, head, pixels, studioBytes(studio))
      images[alloy === 0 ? finish : 'gold' + alloy] =
        'data:image/png;base64,' + Buffer.from(png(pixels, width, height, head[14])).toString('base64')
    }
  }
  return images
}
