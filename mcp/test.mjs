// Exercise the same stdio contract over the isolated container or a local test binary.
import { strict as assert } from 'node:assert'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const command = process.argv[2] || fileURLToPath(new URL('./stdio.sh', import.meta.url))
const rpc = (id, method, params = {}) => ({ jsonrpc: '2.0', id, method, params })
const hello = (protocolVersion) =>
  rpc(1, 'initialize', {
    protocolVersion,
    capabilities: {},
    clientInfo: { name: 'romy-probe-test', version: '1' },
  })
const ready = rpc(undefined, 'notifications/initialized')
const tool = 'romy_dtf_sample'
const call = (id, args = {}) => rpc(id, 'tools/call', { name: tool, arguments: args })
const run = (...messages) => {
  const input = messages.map((m) => (typeof m === 'string' ? m : JSON.stringify(m))).join('\n') + '\n'
  const child = spawnSync(command, [], { input, encoding: 'utf8', timeout: 30000 })
  if (child.error) throw child.error
  assert.equal(child.status, 0, child.stderr)
  assert(child.stdout.endsWith('\n'))
  return child.stdout
    .slice(0, -1)
    .split('\n')
    .map((line) => {
      const reply = JSON.parse(line)
      assert.equal(reply.jsonrpc, '2.0')
      assert.notEqual('result' in reply, 'error' in reply)
      return reply
    })
}

const unusual = 'id "test"\n\\∞' + '['.repeat(40)
const results = run(
  rpc(0, 'tools/list'),
  hello('2025-11-25'),
  call(2),
  ready,
  rpc(3, 'tools/list'),
  call(unusual),
  call(4, { path: '/not-an-input' }),
  rpc(5, 'tools/call', { name: 'document_state' }),
  rpc(6, 'resources/read'),
  rpc(undefined, 'notifications/cancelled'),
  '{',
  '['.repeat(40) + ']'.repeat(40),
  rpc(7, 'ping'),
  hello('2025-11-25'),
  call(8, null),
)
assert.deepEqual(
  results.map((r) => r.id),
  [0, 1, 2, 3, unusual, 4, 5, 6, null, null, 7, 1, 8],
)
assert.deepEqual(
  results.map((r) => r.error?.code ?? 0),
  [-32002, 0, -32002, 0, 0, -32602, -32602, -32601, -32700, -32700, 0, -32600, -32602],
)
assert.equal(results[1].result.protocolVersion, '2025-11-25')
assert.deepEqual(results[1].result.capabilities, { tools: {} })
const tools = results[3].result.tools
assert.deepEqual(
  tools.map((t) => t.name),
  [tool],
)
assert.equal(tools[0].annotations.readOnlyHint, true)
assert.deepEqual(tools[0].inputSchema, { type: 'object', properties: {}, additionalProperties: false })
const answer = results[4].result
assert.match(answer.content[0].text, /synthetic sample/i)
assert.deepEqual(answer.structuredContent, {
  synthetic: true,
  editorConnected: false,
  widthMm: 254,
  heightMm: 127,
  ppi: 300,
  widthPx: 3000,
  heightPx: 1500,
})
const again = run(hello('2025-06-18'), ready, call(2), 'x'.repeat(65537), call(3))
assert.equal(again.length, 3)
assert.equal(again[0].result.protocolVersion, '2025-06-18')
assert.deepEqual(again[1].result, answer)
assert.equal(again[2].error.code, -32600)
console.log('PASS isolated MCP sample, lifecycle, errors, size limits, clean stdout, EOF and restart')
