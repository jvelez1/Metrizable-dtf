// Local control protocols only. Never send a user turn or load the operator's MCP config.
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createInterface } from 'node:readline'

// The two local control protocols: Codex app-server JSON-RPC, and the Claude
// Code control channel. Only the fields this check reads are declared.
type CodexReply = { id?: number; error?: unknown; result?: unknown }
type ClaudeReply = {
  type?: string
  response: { request_id: string; subtype: string; response: unknown }
}
type Reply = CodexReply & Partial<ClaudeReply>
type Discovered = { name: string; tools?: Record<string, unknown> }
type Thread = { thread: { id: string } }
type ServerStatus = { data: Discovered[] }
const quote = (value: string) => "'" + value.replaceAll("'", "'\\''") + "'"

type Request = <T>(method: string, params?: Record<string, unknown>) => Promise<T>
type Send = (message: Record<string, unknown>) => void

export async function run(
  root: string,
  name: string,
  args: string[],
  check: (request: Request, send: Send) => Promise<void>,
  timeout = 45000,
) {
  const cwd = join(root, name)
  await mkdir(cwd)
  const env: NodeJS.ProcessEnv = {
    PATH: process.env.PATH,
    HOME: cwd,
    CODEX_HOME: join(root, 'codex-config'),
    CLAUDE_CONFIG_DIR: join(root, 'claude-config'),
    CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1',
    DISABLE_AUTOUPDATER: '1',
  }
  const proc = spawn(name, args, { cwd, env, stdio: ['pipe', 'pipe', 'ignore'] })
  assert(proc.stdout && proc.stdin, name + ' must expose piped stdio')
  const { stdout, stdin } = proc
  const lines = createInterface({ input: stdout })[Symbol.asyncIterator]()
  const done = new Promise<number | null>((resolve) => {
    proc.once('error', () => resolve(-1))
    proc.once('close', resolve)
  })
  let timedOut = false
  const timer = setTimeout(() => {
    timedOut = true
    proc.kill('SIGKILL')
  }, timeout)
  stdin.on('error', () => {}) // The next read reports early exit.
  let id = 0
  const send: Send = (message) => void stdin.write(JSON.stringify(message) + '\n')
  // Each control method answers with its own documented payload, named by the caller.
  const request: Request = async <T>(method: string, params: Record<string, unknown> = {}) => {
    const current = ++id
    send(
      name === 'codex'
        ? { id: current, method, params }
        : { type: 'control_request', request_id: String(current), request: { subtype: method, ...params } },
    )
    while (true) {
      const line = await lines.next()
      if (line.done) throw Error(name + (timedOut ? ' timed out' : ' stopped before responding'))
      const reply: Reply = JSON.parse(line.value)
      if (name === 'codex' && reply.id === current) {
        if (reply.error) throw Error('Codex rejected ' + method)
        return reply.result as T
      }
      if (reply.type === 'control_response' && reply.response?.request_id === String(current)) {
        if (reply.response.subtype !== 'success') throw Error('Claude Code rejected ' + method)
        return reply.response.response as T
      }
    }
  }
  try {
    await check(request, send)
    stdin.end()
    assert.equal(await done, 0, name + ' did not exit cleanly')
  } finally {
    clearTimeout(timer)
    if (proc.exitCode === null && proc.signalCode === null) proc.kill()
    await done
  }
}

type ToolResult<T> = { isError?: boolean; content?: { text?: string }[]; structuredContent?: T }
type Call = <T>(tool: string, args?: Record<string, unknown>) => Promise<T>

// A temporary profile can only start the test launcher supplied by the caller.
// The private server path and HOME stay out of any persistent Codex settings.
export async function launcherFor(root: string, launcher: string) {
  assert(process.env.HOME, 'the launcher needs the operator HOME to find the Podman machine')
  const command = join(root, 'podman-probe')
  const runId = process.env.ROMY_DTF_PROBE_RUN || 'manual'
  await writeFile(
    command,
    `#!/bin/sh\nexport HOME=${quote(process.env.HOME)} ROMY_DTF_PROBE_RUN=${quote(runId)}\nexec ${quote(launcher)}\n`,
    { mode: 0o700 },
  )
  return command
}

export async function withCodex(
  server: string,
  command: string,
  check: (tools: string[], call: Call) => Promise<void>,
  timeout = 45000,
) {
  const root = await mkdtemp(join(tmpdir(), 'romy-codex-'))
  try {
    await mkdir(join(root, 'codex-config'))
    await writeFile(
      join(root, 'codex-config', 'config.toml'),
      '[mcp_servers.' + server + ']\ncommand = ' + JSON.stringify(command) + '\n',
    )
    await run(
      root,
      'codex',
      ['app-server'],
      async (request, send) => {
        await request('initialize', {
          clientInfo: { name: 'romy_dtf_test', title: 'RomyDTF', version: '0.1.0' },
          capabilities: { experimentalApi: true },
        })
        send({ method: 'initialized', params: {} })
        const { thread } = await request<Thread>('thread/start', {
          ephemeral: true,
          approvalPolicy: 'never',
          sandbox: 'read-only',
        })
        const { data } = await request<ServerStatus>('mcpServerStatus/list', {
          threadId: thread.id,
          serverName: server,
        })
        const entry = data.find((s) => s.name === server)

        assert(entry?.tools, 'Codex did not discover ' + server)
        const call: Call = async <T>(tool: string, args: Record<string, unknown> = {}) => {
          const result = await request<ToolResult<T>>('mcpServer/tool/call', {
            threadId: thread.id,
            server,
            tool,
            arguments: args,
          })
          const message = result.content?.[0]?.text
          assert(!result.isError, tool + ' failed (' + (message ?? 'unknown') + ')')
          assert(result.structuredContent, tool + ' returned no structured data')
          return result.structuredContent
        }
        await check(Object.keys(entry.tools), call)
      },
      timeout,
    )
  } finally {
    await rm(root, { recursive: true, force: true })
  }
}
