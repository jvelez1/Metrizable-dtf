import test from 'node:test'
import assert from 'node:assert/strict'
import { base, type DocumentState } from '../src/model'
import { JSDOM } from 'jsdom'

const w = new JSDOM('', { url: 'http://127.0.0.1:3847/' }).window
Object.assign(globalThis, { location: w.location, history: w.history, sessionStorage: w.sessionStorage })
const doc: DocumentState = {
  source: {
    name: 'private-name.png',
    type: 'png',
    width: 2000,
    height: 1000,
    bytes: new Uint8Array([33, 65]),
    notes: ['icc'],
    mm: 254,
  },
  snapshots: [{ ...base, width: 254 }],
  cursor: 0,
}

test('sharing uses only numeric whitelisted settings and pending pixel checks', async () => {
  const { snapshot, checks } = await import('../src/share')
  assert.deepEqual(checks(doc, doc.snapshots[0]), [1, 3])
  const body = snapshot(
    { doc, sample: false, busy: true, pending: true, error: '', seq: 7 },
    '9007199254740999',
  )
  assert.match(body, /^7 9007199254740999 0 2000 2 0 10 254000 127000 300 35 22 /)
  assert.match(body, /^[0-9 ]+$/)
  assert.equal(body.split(' ').length, 17)
})

test('proposal is an isolated history entry with a locked aspect ratio', async () => {
  const { candidate, differences } = await import('../src/proposal')
  const { heightMM } = await import('../src/model')
  const p = 'a'.repeat(32) + ' edit review '
  const updated = candidate(doc, p + '280000 - - - - - - - 1 - - 1 - - -')
  const next = updated.snapshots[1]
  assert.equal(next.width, 280)
  assert.equal(heightMM(next, updated.source), 140)
  assert.equal(doc.snapshots.length, 1)
  assert.equal(doc.cursor, 0)
  assert.deepEqual(
    differences(doc.snapshots[0], next).map((d) => d[0]),
    ['width', 'black', 'screen'],
  )
  assert.throws(() => candidate(doc, p + '0 - - - - - - - - - - - - - -'))
  assert.throws(() => candidate(doc, p + '280000 - - - - - - - 2 - - - - - -'))
})
