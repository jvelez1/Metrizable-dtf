import assert from 'node:assert/strict'
import test from 'node:test'
import { JSDOM } from 'jsdom'
import { load } from '../src/files'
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
  const real = globalThis.fetch
  try {
    globalThis.fetch = async (url, options) => {
      assert.equal(new Headers(options?.headers).get('authorization'), 'Bearer example')
      requests.push(String(url))
      if (options?.method === 'POST') {
        if (url !== '/api/current/' + rev) return reply(409)
        data = new Uint8Array(await (options.body as Blob).arrayBuffer())
        rev++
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
    rev++
    data = data.map((v, i) => (i === data.length - 1 ? v ^ 1 : v)) // Another tab stored something else.
    const newer = data
    await assert.rejects(service.persist(doc), /conflict/)
    await assert.rejects(service.persist(doc), /conflict/)
    assert.equal(data, newer)
  } finally {
    globalThis.fetch = real
    w.close()
  }
})
