// Local control protocols only. Never send a user turn or load the operator's MCP config.
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { resolve, join } from 'node:path'
import { createInterface } from 'node:readline'
import { fileURLToPath } from 'node:url'
import { setTimeout as wait } from 'node:timers/promises'

const launcher = fileURLToPath(new URL('./stdio.sh', import.meta.url))
const server = 'romy_dtf_probe'
const tool = 'romy_dtf_sample'
const root = await mkdtemp(join(tmpdir(), 'romy-mcp-clients-'))

const command = process.argv[2] ? resolve(process.argv[2]) : join(root, 'podman-probe')
const quote = (value) => "'" + value.replaceAll("'", "'\\''") + "'"

async function run(name, args, check) {
  const cwd = join(root, name)
  await mkdir(cwd)
  const env = {
    PATH: process.env.PATH,
    HOME: cwd,
    CODEX_HOME: join(root, 'codex-config'),
    CLAUDE_CONFIG_DIR: join(root, 'claude-config'),
    CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1',
    DISABLE_AUTOUPDATER: '1',
  }
  const proc = spawn(name, args, { cwd, env, stdio: ['pipe', 'pipe', 'ignore'] })
  const lines = createInterface({ input: proc.stdout })[Symbol.asyncIterator]()
  const done = new Promise((resolve) => {
    proc.once('error', () => resolve(-1))
    proc.once('close', resolve)
  })
  let timedOut = false
  const timer = setTimeout(() => {
    timedOut = true
    proc.kill('SIGKILL')
  }, 45000)
  proc.stdin.on('error', () => {}) // The next read reports early exit.
  let id = 0
  function send(message) {
    proc.stdin.write(JSON.stringify(message) + '\n')
  }
  async function request(method, params = {}) {
    const current = ++id
    send(
      name === 'codex'
        ? { id: current, method, params }
        : { type: 'control_request', request_id: String(current), request: { subtype: method, ...params } },
    )
    while (true) {
      const line = await lines.next()
      if (line.done) throw Error(name + (timedOut ? ' timed out' : ' stopped before responding'))
      const reply = JSON.parse(line.value)
      if (name === 'codex' && reply.id === current) {
        if (reply.error) throw Error('Codex rejected ' + method)
        return reply.result
      }
      if (reply.type === 'control_response' && reply.response.request_id === String(current)) {
        if (reply.response.subtype !== 'success') throw Error('Claude Code rejected ' + method)
        return reply.response.response
      }
    }
  }
  try {
    await check(request, send)
    proc.stdin.end()
    assert.equal(await done, 0, name + ' did not exit cleanly')
  } finally {
    clearTimeout(timer)
    if (proc.exitCode === null && proc.signalCode === null) proc.kill()
    await done
  }
}

try {
  // Only the Podman CLI needs the operator's machine configuration. Both AI
  // clients use disposable homes. No host paths are mounted into the container.
  if (!process.argv[2]) {
    await writeFile(
      command,
      '#!/bin/sh\nexport HOME=' + quote(process.env.HOME) + '\nexec ' + quote(launcher) + '\n',
      { mode: 0o700 },
    )
  }
  await mkdir(join(root, 'codex-config'))
  await writeFile(
    join(root, 'codex-config', 'config.toml'),
    '[mcp_servers.' + server + ']\ncommand = ' + JSON.stringify(command) + '\n',
  )
  await run('codex', ['app-server'], async (request, send) => {
    await request('initialize', {
      clientInfo: { name: 'romy_dtf_test', title: 'RomyDTF', version: '0.1.0' },
      capabilities: { experimentalApi: true },
    })
    send({ method: 'initialized', params: {} })
    const { thread } = await request('thread/start', {
      ephemeral: true,
      approvalPolicy: 'never',
      sandbox: 'read-only',
    })
    const { data } = await request('mcpServerStatus/list', { threadId: thread.id, serverName: server })
    const entry = data.find((s) => s.name === server)
    assert.deepEqual(Object.keys(entry?.tools ?? {}), [tool], 'Codex discovery failed')
    const result = await request('mcpServer/tool/call', { threadId: thread.id, server, tool, arguments: {} })
    assert.deepEqual(result.structuredContent, {
      synthetic: true,
      editorConnected: false,
      widthMm: 254,
      heightMm: 127,
      ppi: 300,
      widthPx: 3000,
      heightPx: 1500,
    })
  })
  console.log('PASS Codex app-server discovered and called ' + tool)
  const config = { mcpServers: { [server]: { command, args: [] } } }
  await run(
    'claude',
    [
      '-p',
      '--input-format',
      'stream-json',
      '--output-format',
      'stream-json',
      '--verbose',
      '--no-session-persistence',
      '--strict-mcp-config',
      '--mcp-config',
      JSON.stringify(config),
      '--setting-sources',
      '',
    ],
    async (request) => {
      await request('initialize')
      for (let i = 0; i < 60; i++) {
        const { mcpServers } = await request('mcp_status')
        const entry = mcpServers.find((item) => item.name === server)
        if (entry?.status === 'connected') {
          assert.deepEqual(
            entry.tools.map((t) => t.name),
            [tool],
          )
          return
        }
        if (entry && entry.status !== 'pending') throw Error('Claude Code MCP status ' + entry.status)
        await wait(250)
      }
      throw Error('Claude Code discovery timed out')
    },
  )
  console.log('PASS Claude Code connected and discovered ' + tool)
} finally {
  await rm(root, { recursive: true, force: true })
}
