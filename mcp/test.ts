// Exercise the same stdio contract over the isolated container or a local test binary.
import { strict as assert } from 'node:assert'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { createInterface } from 'node:readline'
import { fileURLToPath } from 'node:url'

// The JSON-RPC envelope this probe speaks, and the three replies it reads.
type Id = string | number | undefined
type Message = { jsonrpc: '2.0'; id: Id; method: string; params: unknown }
type Reply = { jsonrpc: string; id: Id; result?: unknown; error?: { code: number } }
type Hello = {
  protocolVersion: string
  serverInfo: { name: string; version: string }
  capabilities: Record<string, unknown>
}
type ToolList = {
  tools: { name: string; annotations: Record<string, boolean>; inputSchema: unknown }[]
}
type Answer = { content: { text: string }[]; structuredContent: unknown }

const command = process.argv[2] || fileURLToPath(new URL('./stdio.sh', import.meta.url))
const rpc = (id: Id, method: string, params: unknown = {}): Message => ({
  jsonrpc: '2.0',
  id,
  method,
  params,
})
const tool = 'romy_dtf_sample'
const call = (id: Id, args: unknown = {}) => rpc(id, 'tools/call', { name: tool, arguments: args })
const sample = {
  synthetic: true,
  editorConnected: false,
  widthMm: 254,
  heightMm: 127,
  ppi: 300,
  widthPx: 3000,
  heightPx: 1500,
}

type Request = <T>(message: Message, expectedError?: number) => Promise<T>
type Send = (message: Message | string) => void

async function session(protocolVersion: string, check: (request: Request, send: Send) => Promise<void>) {
  const child = spawn(command, [], { stdio: ['pipe', 'pipe', 'inherit'] })
  const closed = once(child, 'close')
  assert(child.stdout && child.stdin, 'the probe must expose piped stdio')
  const { stdout, stdin } = child
  const lines = createInterface({ input: stdout })[Symbol.asyncIterator]()
  const timer = setTimeout(() => child.kill('SIGKILL'), 30000)
  let writeError: Error | undefined
  stdin.on('error', (err) => {
    writeError = err
  })
  const send: Send = (message) =>
    void stdin.write((typeof message === 'string' ? message : JSON.stringify(message)) + '\n')
  // Wait for each reply. In particular, EOF must not race the SDK's async dispatch.
  // The server answers each method with its own documented result, named by the caller.
  const request: Request = async <T,>(message: Message, expectedError?: number) => {
    send(message)
    const line = await lines.next()
    assert(!line.done, 'No response for ' + message.method)
    const reply: Reply = JSON.parse(line.value)
    assert.equal(reply.jsonrpc, '2.0')
    assert.equal(reply.id, message.id)
    assert.notEqual('result' in reply, 'error' in reply)
    assert.equal(reply.error?.code, expectedError, message.method + ' ' + JSON.stringify(reply.error))
    return reply.result as T
  }
  try {
    await request(rpc(0, 'tools/list'), -32602)
    const hello = await request<Hello>(
      rpc(1, 'initialize', {
        protocolVersion,
        capabilities: {},
        clientInfo: { name: 'romy-probe-test', version: '1' },
      }),
    )
    assert.equal(hello.protocolVersion, protocolVersion)
    assert.equal(hello.serverInfo.name, 'romy-dtf-probe')
    assert.equal(hello.serverInfo.version, '0.2.0', 'Rebuild the rmcp probe before testing')
    assert.deepEqual(Object.keys(hello.capabilities), ['tools'])
    send(rpc(undefined, 'notifications/initialized'))
    await check(request, send)
    stdin.end()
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
  const { tools } = await request<ToolList>(rpc(2, 'tools/list'))
  assert.deepEqual(
    tools.map((t) => t.name),
    [tool],
  )
  const first = tools[0]
  assert(first, 'the probe must publish one tool')
  assert.equal(first.annotations.readOnlyHint, true)
  assert.equal(first.annotations.destructiveHint, false)
  assert.equal(first.annotations.openWorldHint, false)
  assert.deepEqual(first.inputSchema, {
    type: 'object',
    properties: {},
    additionalProperties: false,
  })
  const answer = await request<Answer>(call('id "test"\n\\∞' + '['.repeat(40)))
  assert.match(answer.content[0]!.text, /synthetic sample/i)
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
  assert.deepEqual((await request<Answer>(call(9))).structuredContent, sample)
})
await session('2025-06-18', async (request) => {
  const answer = await request<Answer>(rpc(2, 'tools/call', { name: tool }))
  assert.deepEqual(answer.structuredContent, sample)
})
console.log('PASS rmcp probe 0.2.0, isolated sample, errors, 64 KiB limit, clean stdout, EOF and restart')
