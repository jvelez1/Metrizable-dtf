import assert from 'node:assert/strict'
import test from 'node:test'
import { JSDOM } from 'jsdom'
import { load, pack } from '../src/files'
import { png } from '../src/png'

test('hosted session consumes its launch fragment, serializes writes and refuses a stale revision', async () => {
  const w = new JSDOM('', { url: 'http://127.0.0.1:3847/#key=example' }).window
  Object.assign(globalThis, {
    location: w.location,
    history: w.history,
    sessionStorage: w.sessionStorage,
  })
  const service = await import('../src/service')
  assert.equal(w.location.hash, '')
  assert.equal(service.token, 'example')
  let rev = 13n
  let data = new Uint8Array()
  const reply = (status = 200) => {
    const buffer = new Uint8Array(8 + data.length)
    new DataView(buffer.buffer).setBigUint64(0, rev, true)
    buffer.set(data, 8)
    return new Response(buffer, { status })
  }
  const requests: string[] = []
  let loseReply = false
  let offline = false
  const real = globalThis.fetch
  try {
    globalThis.fetch = async (url, options) => {
      assert.equal(new Headers(options?.headers).get('authorization'), 'Bearer example')
      requests.push(String(url))
      if (offline) return reply(500)
      if (options?.method === 'POST') {
        if (url !== '/api/current/' + rev) return reply(409)
        data = new Uint8Array(await (options.body as Blob).arrayBuffer())
        rev++
        if (loseReply) {
          loseReply = false
          return new Response(new Uint8Array(0)) // Stored, but the revision never arrived.
        }
      }
      return reply()
    }
    assert.equal(await service.restore(), undefined)
    const doc = await load('test.png', png(new Uint8ClampedArray(16), 2, 2, 11811))
    await Promise.all([service.persist(doc), service.persist(doc)])
    assert.deepEqual(requests, ['/api/current', '/api/current/13', '/api/current/14'])
    assert.deepEqual(await service.restore(), doc)
    rev = 90n // A restart renumbers revisions. The stored project is still the one this tab knows.
    await service.persist(doc)
    assert.equal(rev, 91n)
    const edit = (width: number) => ({ ...doc, snapshots: [{ ...doc.snapshots[0], width }] })
    loseReply = true
    await assert.rejects(service.persist(edit(41)), RangeError)
    offline = true
    await assert.rejects(service.persist(edit(42)), /save/)
    await assert.rejects(service.persist(edit(43)), /save/)
    offline = false
    await service.persist(edit(44))
    assert.deepEqual(await load('current.mdtf', data), edit(44))
    rev++
    data = data.map((v, i) => (i === 15 ? v ^ 1 : v)) // Damage leaves the digest untouched.
    const damaged = data
    await assert.rejects(service.persist(edit(45)), /conflict/)
    await assert.rejects(service.restore(), /stored/)
    await assert.rejects(service.persist(edit(46)))
    assert.equal(data, damaged)
    assert.deepEqual(new Uint8Array(service.unreadable!.project), damaged)
    service.startAgain()
    await service.persist(doc)
    assert.deepEqual(await service.restore(), doc)
    rev++
    data = data.map((v, i) => (i === data.length - 1 ? v ^ 1 : v)) // Another tab stored something else.
    const newer = data
    await assert.rejects(service.persist(doc), /conflict/)
    await assert.rejects(service.persist(doc), /conflict/)
    assert.equal(data, newer)
    // Two distinct rows can have byte-identical .mdtf files. A restart
    // must not redirect an edit to the wrong one, or replay a stale switch.
    data = new Uint8Array(await (await pack(doc)).arrayBuffer())
    let active = 1
    let writes = 0
    globalThis.fetch = async (url, options) => {
      if (options?.method === 'POST') {
        writes++
        return reply(409)
      }
      if (String(url).startsWith('/api/library/'))
        return Response.json({
          current: active,
          projects: [],
          items: [1, 2].map((id) => ({
            id,
            name: 'test.png',
            project: '',
            label: '',
            favorite: 0,
            trash: 0,
            asset: 1,
            stored: 1,
          })),
        })
      return reply()
    }
    await service.restore()
    await service.catalog()
    active = 2
    rev++
    await assert.rejects(service.persist(edit(45), { id: 1, existing: true, project: '' }), /conflict/)
    assert.equal(writes, 1)
    await service.restore()
    await service.catalog()
    rev++
    await assert.rejects(service.persist(edit(45), { id: 1, existing: true, project: '' }), /conflict/)
    assert.equal(writes, 2)
  } finally {
    globalThis.fetch = real
    w.close()
  }
})
