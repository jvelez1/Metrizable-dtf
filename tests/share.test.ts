import test from 'node:test'
import assert from 'node:assert/strict'
import { advance, base, check, shapes, type DocumentState, type Settings } from '../src/model'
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
  assert.match(body, /^7 9007199254740999 0 2000 2 0 10 0 1 254000 127000 300 35 22 /)
  assert.match(body, /^[0-9 ]+$/)
  assert.equal(body.split(' ').length, 28)
  assert.match(body, / 0 0 0 100 220 0 250 0 3000 1$/)
  // The engine's test reads the same order.
  const s: Settings = {
    ...base,
    ...{ clean: true, shape: 'stochastic', shadows: 60, highlights: 5, detail: 80, detailWidth: 0.33 },
    ...{ edge: 12, dot: 0.3, wear: 45, wearSize: 3.5, seed: 9 },
  }
  const later = { ...doc, snapshots: [s] }
  const text = snapshot({ doc: later, sample: false, busy: true, pending: true, error: '', seq: 7 }, '1')
  assert.match(text, / 192 18 \d+ 0 7 60 5 80 330 12 300 45 3500 9$/)
  assert.deepEqual([shapes[7], shapes[8], shapes.length], ['stochastic', 'custom', 9])
})

test('an undo shows every setting it changes, and a proposal keeps the later ones', async () => {
  const { candidate, differences } = await import('../src/proposal')
  const after = check({
    ...doc.snapshots[0],
    ...{ shape: 'custom', pattern: '0123abcd', shadows: 60, highlights: 5, detail: 80, detailWidth: 0.33 },
    ...{ edge: 12, clean: true, dot: 0.3, wear: 45, wearSize: 3.5, seed: 9 },
  })
  const diff = differences(doc.snapshots[0], after)
  assert.deepEqual(diff.map((d) => d[0]).sort(), Object.keys(after).filter((k) => !(k in base)).sort())
  assert.deepEqual(diff.find((d) => d[0] === 'shadows'), ['shadows', '', 60])
  const next = candidate(advance(doc, after), 'a'.repeat(32) + ' edit review - - - - 40 - - - - - - - - - - - - - - - - - - - -')
  assert.deepEqual(next.snapshots[2], { ...after, reduction: 40 })
})

test('proposal is an isolated history entry with a locked aspect ratio', async () => {
  const { candidate, differences } = await import('../src/proposal')
  const { heightMM } = await import('../src/model')
  const p = 'a'.repeat(32) + ' edit review '
  const updated = candidate(doc, p + '280000 - - - - - - - 1 - - 1 - - - - - - - - - - - - -')
  const next = updated.snapshots[1]
  assert.equal(next.width, 280)
  assert.equal(heightMM(next, updated.source), 140)
  assert.equal(doc.snapshots.length, 1)
  assert.equal(doc.cursor, 0)
  assert.deepEqual(
    differences(doc.snapshots[0], next).map((d) => d[0]),
    ['width', 'black', 'screen'],
  )
  assert.throws(() => candidate(doc, p + '0 - - - - - - - - - - - - - - - - - - - - - - - -'))
  assert.throws(() => candidate(doc, p + '280000 - - - - - - - 2 - - - - - - - - - - - - - - - -'))
})

test('a proposal can prepare the whole screen, and separate tones stay in pairs', async () => {
  const { candidate, differences } = await import('../src/proposal')
  const edit = (d: DocumentState, values: string) => candidate(d, 'a'.repeat(32) + ' edit review ' + values)
  const all = edit(doc, '- - - - 25 - - 7 - - - 1 1 - - 1 60 5 80 330 12 300 45 3500 9')
  const wanted = {
    ...{ reduction: 25, shape: 'stochastic', screen: true, fine: true, clean: true, shadows: 60 },
    ...{ highlights: 5, detail: 80, detailWidth: 0.33, edge: 12, dot: 0.3, wear: 45, wearSize: 3.5, seed: 9 },
  }
  assert.deepEqual(all.snapshots[1], check({ ...doc.snapshots[0], ...wanted } as Settings))
  assert.equal(differences(doc.snapshots[0], all.snapshots[1]).length, Object.keys(wanted).length)
  const tones = (d: DocumentState) => [d.snapshots.at(-1)!.shadows, d.snapshots.at(-1)!.highlights]
  const some = edit(doc, '- - - - 40 - - - - - - - - - - - 60 - - - - - - - -')
  assert.deepEqual(tones(some), [60, 0])
  assert.deepEqual(tones(edit(some, '- - - - 30 - - - - - - - - - - - - - - - - - - - -')), [60, 0])
  // Equal values use one reduction again.
  assert.deepEqual(tones(edit(some, '- - - - - - - - - - - - - - - - 40 40 - - - - - - -')), [undefined, undefined])
  for (const bad of ['- - - - - - - 8', '- - - - - - - - - - - - - - - 2', '- - - - - - - - - - - - - - - - 101'])
    assert.throws(() => edit(doc, [...bad.split(' '), ...Array(25).fill('-')].slice(0, 25).join(' ')), /range/)
})

test('undo and redo select existing steps without extending history', async () => {
  const { candidate } = await import('../src/proposal')
  const id = 'b'.repeat(32)
  const next = candidate(doc, id + ' edit requested 280000 - - - - - - - - - - - - - - - - - - - - - - - -')
  const undo = candidate(next, id + ' undo requested ')
  assert.equal(undo.cursor, 0)
  assert.equal(undo.snapshots, next.snapshots)
  assert.deepEqual(candidate(undo, id + ' redo requested '), next)
  assert.throws(() => candidate(doc, id + ' undo requested '))
})

test('lost commit response reconciles once and a dirty peer cannot adopt the next revision', async (t) => {
  const { png } = await import('../src/png')
  const { pack, load } = await import('../src/files')
  const { restore, commitReviewed, refreshReviewed, currentRevision } = await import('../src/service')
  const original = await load('private.png', png(new Uint8ClampedArray(16).fill(255), 2, 2, 11811))
  const updated = { ...original, snapshots: [...original.snapshots, { ...base, width: 20 }], cursor: 1 }
  let stored = await pack(original),
    revision = 42n,
    writes = 0
  t.mock.method(globalThis, 'fetch', async (path: string, options: RequestInit) => {
    if (path === '/api/share/commit') {
      writes++
      stored = (options.body as Blob).slice(32)
      revision++
      throw Error('lost')
    }
    assert.equal(path, '/api/current')
    const prefix = new ArrayBuffer(8)
    new DataView(prefix).setBigUint64(0, revision, true)
    return new Response(new Blob([prefix, stored]))
  })
  await restore()
  await commitReviewed(updated, 'b'.repeat(64), 'a'.repeat(32), '42')
  assert.equal(currentRevision(), '43')
  assert.equal(writes, 1)
  await assert.rejects(commitReviewed(updated, 'b'.repeat(64), 'a'.repeat(32), '42'), /conflict/)
  revision++
  stored = await pack(original)
  let calls = 0
  assert.equal(await refreshReviewed('44', updated, () => ++calls < 3), undefined)
  assert.equal(currentRevision(), '43')
  assert.equal((await refreshReviewed('44', updated, () => true))?.cursor, 0)
  assert.equal(currentRevision(), '44')
})

test('AI markers survive reopen and follow history trimming, replacement and branching', async () => {
  const { png } = await import('../src/png')
  const { pack, load } = await import('../src/files')
  const { candidate } = await import('../src/proposal')
  const start = await load('logo.png', png(new Uint8ClampedArray(16).fill(255), 2, 2, 11811))
  const edit = 'a'.repeat(32) + ' edit requested 280000' + ' -'.repeat(24)
  const first = candidate(start, edit)
  const reopened = await load('test.mdtf', new Uint8Array(await (await pack(first)).arrayBuffer()))
  assert.deepEqual(reopened.aiSteps, [1])
  assert.equal(advance({ ...reopened, cursor: 0 }, base).aiSteps, undefined)
  assert.equal(advance(reopened, base, true).aiSteps, undefined)
  let d = first
  for (let i = 0; i < 99; ++i) d = advance(d, base)
  assert.deepEqual(d.aiSteps, [0])
  assert.equal(advance(d, base).aiSteps, undefined)
  for (const aiSteps of [[-1], [1, 1], [1, 0], [2], [0.2]]) {
    const blob = await pack({ ...first, aiSteps })
    await assert.rejects(load('test.mdtf', new Uint8Array(await blob.arrayBuffer())), /project/)
  }
})
