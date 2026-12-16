import { heightMM, unconfirmed, type DocumentState, type Settings, type Outputs } from './model'
// Stable order shared with engine/src/share.rs. No editor strings cross the bridge.
export const messages = [
  'Confirm print width. Source size was inferred.',
  'Embedded profile detected. Browser conversion to sRGB is unverified.',
  'Export resolution is below the 300 ppi reference.',
  'Source resolution below 300 ppi. Enlarging cannot recover detail.',
  'Exceeds the example sheet (560 × 1,000 mm). Check your actual sheet size.',
  'No ink left',
  'No clear pixels detected. Check the background.',
  'Check how partial opacity and halftone gaps will print.',
  'This shape shifts tones at 0° and 90° with this frequency. Try 22°.',
]
// Only the size and the ink counts of a result matter here, so a caller that has
// just those, such as the headless runner, does not have to invent the rest.
export type Counted = Pick<Outputs, 'w' | 'h' | 'visible' | 'partial'>
export function checks(d: DocumentState | undefined, s: Settings, r?: Counted) {
  // With up to 6 samples per cell, aligned cells miss the requested tone by 5 to 24 points.
  const shape = s.shape && !['circle', 'stochastic'].includes(s.shape)
  return [
    d && unconfirmed(d),
    d?.source.notes.includes('icc'),
    s.ppi < 300,
    d?.source.type === 'png' && (d.source.width * 25.4) / s.width < 299.95,
    s.width > 560 || (d && heightMM(s, d.source) > 1000),
    r?.visible === 0,
    r && r.visible === r.w * r.h,
    r && (r.partial > 0 || s.screen),
    s.screen && shape && s.angle % 90 === 0 && s.ppi / s.lpi <= 6,
  ].flatMap((active, i) => (active ? [i] : []))
}
