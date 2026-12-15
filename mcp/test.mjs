// Exercise the same stdio contract over the isolated container or a local test binary.
import { strict as assert } from 'node:assert'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { createInterface } from 'node:readline'
import { fileURLToPath } from 'node:url'

const command = process.argv[2] || fileURLToPath(new URL('./stdio.sh', import.meta.url))
const rpc = (id, method, params = {}) => ({
  jsonrpc: '2.0',
  id,
  method,
  params,
})
const tool = 'romy_dtf_sample'
const call = (id, args = {}) => rpc(id, 'tools/call', { name: tool, arguments: args })
const sample = {
  synthetic: true,
  editorConnected: false,
  widthMm: 254,
  heightMm: 127,
  ppi: 300,
  widthPx: 3000,
  heightPx: 1500,
}

async function session(protocolVersion, check) {
  const child = spawn(command, [], { stdio: ['pipe', 'pipe', 'inherit'] })
  const closed = once(child, 'close')
  const lines = createInterface({ input: child.stdout })[Symbol.asyncIterator]()
  const timer = setTimeout(() => child.kill('SIGKILL'), 30000)
  let writeError
  child.stdin.on('error', (err) => {
    writeError = err
  })
  const send = (message) =>
    child.stdin.write((typeof message === 'string' ? message : JSON.stringify(message)) + '\n')
  // Wait for each reply. In particular, EOF must not race the SDK's async dispatch.
  async function request(message, expectedError) {
    send(message)
    const line = await lines.next()
    assert(!line.done, 'No response for ' + message.method)
    const reply = JSON.parse(line.value)
    assert.equal(reply.jsonrpc, '2.0')
    assert.equal(reply.id, message.id)
    assert.notEqual('result' in reply, 'error' in reply)
    assert.equal(reply.error?.code, expectedError, message.method + ' ' + JSON.stringify(reply.error))
    return reply.result
  }
  try {
    await request(rpc(0, 'tools/list'), -32602)
    const hello = await request(
      rpc(1, 'initialize', {
        protocolVersion,
        capabilities: {},
        clientInfo: { name: 'romy-probe-test', version: '1' },
      }),
    )
    assert.equal(hello.protocolVersion, protocolVersion)
    assert.equal(hello.serverInfo.name, 'romy-dtf-probe')
    assert.equal(hello.serverInfo.version, '0.1.1', 'Rebuild the rmcp probe before testing')
    assert.deepEqual(Object.keys(hello.capabilities), ['tools'])
    send(rpc(undefined, 'notifications/initialized'))
    await check(request, send)
    child.stdin.end()
    assert.equal((await lines.next()).done, true, 'Unexpected stdout after the final response')
    const [status, signal] = await closed
    assert.ifError(writeError)
    assert.equal(status, 0, 'Probe did not exit cleanly. Signal ' + signal)
  } finally {
    clearTimeout(timer)
    if (child.exitCode === null && !child.signalCode) child.kill()
    await closed
  }
}

await session('2025-11-25', async (request, send) => {
  const { tools } = await request(rpc(2, 'tools/list'))
  assert.deepEqual(
    tools.map((t) => t.name),
    [tool],
  )
  assert.equal(tools[0].annotations.readOnlyHint, true)
  assert.equal(tools[0].annotations.destructiveHint, false)
  assert.equal(tools[0].annotations.openWorldHint, false)
  assert.deepEqual(tools[0].inputSchema, {
    type: 'object',
    properties: {},
    additionalProperties: false,
  })
  const answer = await request(call('id "test"\n\\∞' + '['.repeat(40)))
  assert.match(answer.content[0].text, /synthetic sample/i)
  assert.deepEqual(answer.structuredContent, sample)
  await request(call(3, { path: '/not-an-input' }), -32602)
  await request(rpc(4, 'tools/call', { name: 'document_state' }), -32602)
  await request(rpc(5, 'resources/read', { uri: 'romy-dtf://example' }), -32601)
  await request(rpc(6, 'tools/list', { cursor: 'extra' }), -32602)
  // rmcp drops incomplete JSON. A subsequent ping must be the next reply.
  send('{')
  await request(rpc(7, 'ping'))
  // The ID and method precede the oversized payload so rmcp can correlate its rejection.
  await request(call(8, { x: 'z'.repeat(65537) }), -32600)
  assert.deepEqual((await request(call(9))).structuredContent, sample)
})
await session('2025-06-18', async (request) => {
  const answer = await request(rpc(2, 'tools/call', { name: tool }))
  assert.deepEqual(answer.structuredContent, sample)
})
console.log('PASS rmcp probe 0.1.1, isolated sample, errors, 64 KiB limit, clean stdout, EOF and restart')
