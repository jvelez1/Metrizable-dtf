// Local control protocols only. Never send a user turn or load the operator's MCP config.
import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { resolve, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { setTimeout as wait } from 'node:timers/promises'

import { launcherFor, run, withCodex } from './test-client'

type ClaudeStatus = {
  mcpServers: { name: string; status: string; tools: { name: string }[] }[]
}

const launcher = fileURLToPath(new URL('./stdio.sh', import.meta.url))
const server = 'romy_dtf_probe'
const tool = 'romy_dtf_sample'
const root = await mkdtemp(join(tmpdir(), 'romy-mcp-clients-'))

try {
  const command = process.argv[2] ? resolve(process.argv[2]) : await launcherFor(root, launcher)
  await withCodex(server, command, async (tools, call) => {
    assert.deepEqual(tools, [tool], 'Codex discovery failed')
    assert.deepEqual(await call(tool), {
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
    root,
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
        const { mcpServers } = await request<ClaudeStatus>('mcp_status')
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
