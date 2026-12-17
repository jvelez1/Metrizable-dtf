// Run only through scripts/verify-hosted.sh against a new, empty installation.
// The local app-server control protocol never sends a model turn.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { setTimeout as wait } from 'node:timers/promises'
import { chromium } from 'playwright'
import { PNG } from 'pngjs'
import { launcherFor, withCodex } from '../mcp/test-client'
import type { ShareMeasurement, ShareProposal, ShareState, ShareStatus } from './mcp-host'

const root = process.argv[2]
const keyFile = process.env.ROMY_DTF_KEY_FILE
assert(root === process.cwd() && keyFile && keyFile.startsWith(root + '/romy-check-'))
const key = readFileSync(keyFile, 'utf8')
assert(/^[a-f0-9]{64}$/.test(key))
const origin = 'http://127.0.0.1:8080'
const initial = await fetch(origin + '/api/current', {
  headers: { Authorization: 'Bearer ' + key },
  redirect: 'error',
})
assert.equal(initial.status, 200)
assert.equal((await initial.arrayBuffer()).byteLength, 8, 'Expected an empty test host')
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH })
try {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'en-US' })
  context.setDefaultTimeout(30000)
  const problems: string[] = []
  await context.route(/^https?:/, (route) => {
    if (new URL(route.request().url()).origin === origin) return route.continue()
    problems.push('unexpected external request')
    return route.abort()
  })
  async function open() {
    const page = await context.newPage()
    page.on('pageerror', (error) => problems.push(error.name))
    await page.goto(origin + '/#key=' + key + '&live=1').catch(() => {
      throw Error('Could not open private test link')
    })
    await page.getByRole('button', { name: 'MCP · Live', exact: true }).waitFor()
    assert(page.url() === origin + '/', 'Launch fragment was not cleared')
    return page
  }
  let page = await open()
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  const filename = (hasText: string) => page.locator('.filename strong', { hasText }).waitFor()
  await button('Workspace').click()
  await page.getByRole('navigation').getByRole('button', { name: 'Designs', exact: true }).click()
  await button('Open Circuit 08.svg').click()
  await filename('Circuit 08.svg')
  await page.locator('.local', { hasText: 'Saved locally' }).waitFor()
  await button('MCP · Live').waitFor()
  await button('Effects').click()

  const live = await launcherFor(join(root, 'live'), join(root, 'live.sh'))
  await withCodex(
    'romy_dtf_live_test',
    live,
    async (tools, call) => {
      assert(tools.includes('commands_edit'))
      const target = ({ documentId, revision, sequence }: ShareState) => ({ documentId, revision, sequence })
      async function settled(after?: ShareState) {
        for (let i = 0; i < 100; i++) {
          // The native save may be acknowledged before the tab sends its new snapshot.
          const state = await call<ShareState>('document_state').catch((error: unknown) => {
            if (error instanceof Error && error.message === 'document_state failed (conflict)') return
            throw error
          })
          if (
            state?.save === 'saved' &&
            (state.render === 'exact' || state.render === 'draft') &&
            state.revision !== after?.revision
          ) {
            if (after) assert.equal(state.documentId, after.documentId)
            return state
          }
          await wait(150)
        }
        throw Error('Live did not publish a saved revision')
      }
      async function done({ proposalId }: ShareProposal, expected: string) {
        assert.match(proposalId, /^[a-f0-9]{32}$/)
        for (let i = 0; i < 120; i++) {
          const { status } = await call<ShareStatus>('request_status', { proposalId })
          if (status === expected) return
          assert(['requested', 'rendering'].includes(status), 'Unexpected Live status ' + status)
          await wait(150)
        }
        throw Error('Live did not reach ' + expected)
      }
      const before = await settled()
      assert.deepEqual(before.studio, { svgObjectCount: 4, layers: [] })
      const effectMix = [
        { finish: 'glitter', strength: 75, scale: 110 },
        { finish: 'puff', strength: 70, scale: 100 },
      ]
      const changes = {
        width: 25.4,
        selectionObjects: [2],
        finish: 'gold',
        goldStyle: 'Rose gold',
        effectMix,
      }
      await done(await call<ShareProposal>('commands_edit', { ...target(before), changes }), 'applied')
      const edited = await settled(before)
      assert.equal(edited.settings.width, 25.4)
      assert.equal(edited.studio?.layers.length, 1)
      const layer = edited.studio.layers[0]
      assert.equal(layer.finish, 'gold')
      assert.equal(layer.goldStyle, 'Rose gold')
      assert.deepEqual(layer.selectionObjects, [2])
      assert.deepEqual(layer.effectMix, effectMix)
      await button('Combine effects').click()
      assert.equal(await page.getByLabel('Glitter · Strength', { exact: true }).inputValue(), '75')
      await done(await call<ShareProposal>('history_undo', target(edited)), 'applied')
      const undone = await settled(edited)
      assert.deepEqual(undone.studio, before.studio)
      assert.equal(undone.settings.width, before.settings.width)
      await done(await call<ShareProposal>('history_redo', target(undone)), 'applied')
      const restored = await settled(undone)
      assert.deepEqual(restored.studio, edited.studio)
      const out = await call<ShareProposal>('export_create', target(restored))
      await done(out, 'generated')
      const bytes = readFileSync(join(root, 'exports', 'RomyDTF-' + out.proposalId + '.png'))
      const png = PNG.sync.read(bytes, { checkCRC: true })
      assert.deepEqual([png.width, png.height], [300, 210])
      const density = bytes.indexOf('pHYs')
      assert(density > 0)
      assert.deepEqual(
        [bytes.readUInt32BE(density + 4), bytes.readUInt32BE(density + 8), bytes[density + 12]],
        [11811, 11811, 1],
      )
      await button('Export PNG').click()
      const download = page.waitForEvent('download')
      await button('Download PNG').click()
      assert(bytes.equals(readFileSync(await (await download).path())), 'Manual and Live exports differ')
      console.log(
        'PASS Codex Live selected an object, mixed finishes, undid and redid, and matched the manual PNG',
      )
      const garment = page.getByRole('dialog', { name: 'Garment Studio', exact: true })
      await done(await call<ShareProposal>('garment_configure', {
        ...target(restored), changes: { model: 'hood-1', size: 'XL', color: '#101010' },
      }), 'applied')
      const front = await settled(restored)
      await garment.getByRole('button', { name: 'Apply placement' }).waitFor()
      await done(await call<ShareProposal>('garment_add_placement', {
        ...target(front), changes: { zone: 'left', width: 50.8, fromZone: 'front' },
      }), 'applied')
      const sleeve = await settled(front)
      await garment.getByRole('button', { name: 'Left sleeve', pressed: true }).waitFor()
      const print = await call<ShareProposal>('garment_export', { ...target(sleeve), changes: { zone: 'left' } })
      await done(print, 'generated')
      const manual = page.waitForEvent('download')
      await button('Download print PNG').click()
      const image = readFileSync(join(root, 'exports', 'RomyDTF-' + print.proposalId + '.png'))
      assert(image.equals(readFileSync(await (await manual).path())))
      assert.equal(PNG.sync.read(image).width, 600)
      await garment.getByRole('button', { name: 'Close', exact: true }).click()
      console.log('PASS Codex Live opened the hoodie, added a sleeve and matched the manual zone PNG')
    },
    180000,
  )

  await button('Workspace').click()
  await page.locator('.shortcuts').getByRole('button', { name: 'New project', exact: true }).click()
  await page.getByLabel('Project name', { exact: true }).fill('Winter collection')
  await button('Create').click()
  await button('Import into project').waitFor()
  await button('Project MCP').click()
  await page.getByLabel('Allow automatic edits, undo and redo').check()
  await page.getByLabel('Allow creating variants').check()
  await page.locator('dialog[open] input[accept=".png,.svg"]').setInputFiles({
    name: 'Approved.svg',
    mimeType: 'image/svg+xml',
    buffer: Buffer.from(
      '<svg xmlns="http://www.w3.org/2000/svg" width="25.4mm" height="12.7mm" viewBox="0 0 2 1"><path fill="red" d="M0 0h1v1H0z"/></svg>',
    ),
  })
  await button('Allow edits for 1 hour').click()
  await button('Project access active').waitFor()
  await page.close()
  const project = await launcherFor(join(root, 'project'), join(root, 'project.sh'))
  await withCodex(
    'romy_dtf_project_test',
    project,
    async (tools, call) => {
      assert(tools.includes('project_import'))
      assert(tools.includes('project_variant'))
      type Scope = { grantId: string; revision: string }
      type Target = Scope & { designId: number }
      const scope = await call<Scope & { items: unknown[]; importReady: boolean; canCreateVariants: boolean }>('project_search', {
        query: '',
      })
      assert.deepEqual(scope.items, [])
      assert(scope.importReady && scope.canCreateVariants)
      const { grantId, revision } = scope
      const created = await call<Target>('project_import', { grantId, revision })
      const changes = { width: 50.8, finish: 'chrome' }
      const edited = await call<Target>('project_edit', { ...created, changes })
      const { output } = await call<{ output: ShareMeasurement }>('project_inspect', {
        grantId,
        revision: edited.revision,
        designId: created.designId,
      })
      assert.deepEqual(output, { widthPx: 600, heightPx: 300 })
      const fork = await call<Target>('project_variant', {
        grantId, revision: edited.revision, designId: created.designId, name: 'Copper',
      })
      assert.notEqual(fork.designId, created.designId)
      await call('project_edit', { ...fork, changes: { width: 25.4, finish: 'gold' } })
      page = await open()
      await filename('Circuit 08.svg')
      await button('Workspace').click()
      await page.getByRole('navigation').getByRole('button', { name: 'Projects', exact: true }).click()
      await page.locator('.groups button', { hasText: 'Winter collection' }).click()
      await button('Open Approved.svg').click()
      await filename('Approved.svg')
      assert.equal(await page.getByLabel('Width', { exact: true }).inputValue(), '50.8')
      await button('Variants').click()
      const compare = page.getByRole('dialog', { name: 'Variants', exact: true })
      await button('Review PNG Copper').waitFor()
      await compare.getByRole('button', { name: 'Paper', exact: true }).click()
      const sizes = await compare.locator('.frame.paper canvas').evaluateAll(nodes =>
        nodes.map(el => el.getBoundingClientRect().width),
      )
      assert.equal(sizes.length, 2)
      assert(Math.abs(sizes[0] - sizes[1] * 2) < 1 && sizes[1] > 0)
      await button('Review PNG Copper').click()
      const download = page.waitForEvent('download')
      await button('Download PNG').click()
      const file = await download
      assert.equal(file.suggestedFilename(), 'Copper_25.4mm_300ppi.png')
      const png = PNG.sync.read(readFileSync(await file.path()))
      assert.deepEqual([png.width, png.height], [300, 150])
      await filename('Copper')
      await page.reload()
      await filename('Copper')
      assert.equal(await page.getByLabel('Width', { exact: true }).inputValue(), '25.4')
      console.log('PASS Codex Project fork, shared scale, selected PNG and reopened variant')
      await button('Workspace').click()
      await button('Project access active').click()
      await button('Revoke project access').click()
      await button('Project access active').waitFor({ state: 'hidden' })
      await assert.rejects(call('project_search', { query: '' }), /not_authorized/)
      console.log(
        'PASS Codex Project imported and edited with the tab closed, reopened, then lost access on revocation',
      )
    },
    180000,
  )
  assert.deepEqual(problems, [])
} finally {
  await browser.close()
}
