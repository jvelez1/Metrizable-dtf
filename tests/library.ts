import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, copyFileSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { execFileSync } from 'node:child_process'
import type { Harness } from './mcp-host'
import { load } from '../src/files'
import { execute } from '../mcp/project.mjs'

// Each phase creates a new editor and native process. The second runs
// against a stopped, byte-for-byte backup under a different data root.
export function checkRestart() {
  const root = mkdtempSync(join(tmpdir(), 'romy-library-'))
  try {
    const run = (phase: string) =>
      execFileSync(process.execPath, ['--import', 'tsx', 'tests/editor.ts', '--library-' + phase], {
        env: { ...process.env, ROMY_FIXTURE_ROOT: root },
        stdio: 'inherit',
      })
    run('migration')
    assert.deepEqual(
      readFileSync(join(root, 'migration', 'current.mdtf')),
      readFileSync('tests/fixtures/v1-e982020.mdtf'),
    )
    run('write')
    copyFileSync(join(root, 'write', 'workspace.sqlite3'), join(root, 'backup.sqlite3'))
    run('restore')
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
}

const original =
  '<svg xmlns="http://www.w3.org/2000/svg" width="70mm" height="70mm"><circle cx="10" cy="10" r="8" fill="red"/></svg>'
export async function exerciseLibrary({ w, host, click, button, until }: Harness, restart: boolean) {
  Object.assign(globalThis, { DOMParser: w.DOMParser, XMLSerializer: w.XMLSerializer })
  const d = w.document
  const ready = async () =>
    until(
      () =>
        !d.querySelector('dialog[open]') &&
        d.querySelector('.local')?.textContent?.trim() === 'Saved locally',
    )
  const workspace = async () => {
    click('Workspace')
    await until(() => !!d.querySelector('.desk[open]') && button('Import file')?.disabled === false)
  }
  const action = async (label: string) => {
    await until(() => button(label)?.disabled === false)
    click(label)
  }
  const width = () => d.querySelector<HTMLInputElement>('[aria-label=Width]')?.value
  const input = (selector: string, value: string, event = 'input') => {
    const f = d.querySelector<HTMLInputElement>(selector)
    assert(f, selector)
    f.value = value
    f.dispatchEvent(new w.Event(event, { bubbles: true }))
  }
  const change = async (value: string) => {
    input('[aria-label=Width]', value, 'change')
    await until(() => d.querySelector('.local')?.textContent?.trim() === 'Saving…')
    await ready()
  }
  const read = async () => {
    const res = await host.request('/api/current', { headers: { Authorization: 'Bearer fixture' } })
    assert.equal(res.status, 200)
    return load('current.mdtf', new Uint8Array((await res.arrayBuffer()).slice(8)))
  }
  const checkBytes = async () => assert.equal(new TextDecoder().decode((await read()).source.bytes), original)
  if (process.argv.includes('--library-migration')) {
    await ready()
    assert.equal(width(), '90.5')
    const before = await read()
    assert.equal(before.cursor, 5)
    assert.equal(before.source.name, 'Recuperación v1.svg')
    click('Redo')
    await until(() => d.querySelector('.local')?.textContent?.trim() === 'Saving…')
    await ready()
    const after = await read()
    assert.equal(after.cursor, 6)
    assert.deepEqual(after.source.bytes, before.source.bytes)
    await workspace()
    await action('Open Low Tide.svg')
    await ready()
    await workspace()
    await action('Open Recuperación v1.svg')
    await ready()
    assert.deepEqual((await read()).source.bytes, before.source.bytes)
    assert.equal((await read()).cursor, 6)
    console.log(
      'PASS migration of original v1 autosave, untouched legacy backup, redo and reopen with identical artwork',
    )
    return
  }
  if (!restart) {
    await workspace()
    await action('Design actions Dalia')
    await action('Duplicate')
    await until(() => !!button('Open Dalia · Copy'))
    await action('Back to editor')
    await change('165')
    await workspace()
    click('New project')
    await until(() => !!d.querySelector('.desk form'))
    input('.desk form input', 'Verano ñ')
    await action('Create')
    await until(() => !!button('Import into project'))
    const f = d.querySelector('input[accept=".mdtf,.svg,.png"]')
    assert(f)
    const blob = new Blob([original])
    Object.defineProperty(f, 'files', {
      value: [{ size: blob.size, name: 'Sol.svg', arrayBuffer: () => blob.arrayBuffer() }],
    })
    f.dispatchEvent(new w.Event('change', { bubbles: true }))
    await ready()
    assert.equal(width(), '70')
    await change('127')
    await workspace()
    await action('Project MCP')
    await action('Share read only for 1 hour')
    await action('Project access active')
    await action('Revoke project access')
    await action('Project MCP')
    const edit = d.querySelector<HTMLInputElement>('dialog[open] input[type=checkbox]')
    assert(edit)
    edit.click()
    await until(() => !!d.querySelector('dialog[open] input[accept=".png,.svg"]'))
    const picker = d.querySelector('dialog[open] input[accept=".png,.svg"]')
    assert(picker)
    Object.defineProperty(picker, 'files', {
      value: [{ size: blob.size, name: 'Approved.svg', arrayBuffer: () => blob.arrayBuffer() }],
    })
    picker.dispatchEvent(new w.Event('change', { bubbles: true }))
    await action('Allow edits for 1 hour')
    await until(() => !!button('Project access active'))
    const send = (op: string, body?: Blob | string) =>
      host.request(
        '/api/project/' + op,
        {
          method: 'POST',
          headers: { Authorization: 'Project ' + 'c'.repeat(64) },
          body,
        },
        true,
      )
    const list = await (await send('search')).json()
    assert.equal(list.items.length, 1)
    assert.equal(list.importReady, true)
    const target = { grantId: list.grantId, revision: list.revision, designId: list.items[0].designId }
    const invoke = (op: string, args: unknown) => execute(op, args, send, 'target/release/romy-dtf')
    const edited = await invoke('edit', { ...target, changes: { width: 129 } })
    await until(() => width() === '129')
    await action('Back to editor')
    await invoke('undo', { ...target, revision: edited.revision })
    await until(() => width() === '127')
    await workspace()
    await action('Project access active')
    await action('Revoke project access')
    await until(() => !!button('Project MCP'))
    assert.equal((await send('search')).status, 403)
    console.log('PASS Workspace grant, automatic project refresh, canvas undo and revocation')
    await action('Back to editor')
    await change('138')
    click('Undo')
    await until(() => width() === '127')
    await workspace()
    await action('Favorite Sol')
    await until(() => button('Favorite Sol')?.getAttribute('aria-pressed') === 'true')
    await action('Design actions Sol')
    await action('Rename')
    await until(() => !!d.querySelector('.actionsDialog input'))
    input('.actionsDialog input', 'Sol de Málaga')
    await action('Rename')
    await action('Design actions Sol de Málaga')
    await action('Duplicate')
    await action('Open Sol de Málaga · Copy')
    await ready()
    assert.equal(width(), '127')
    await change('201')
    await checkBytes()
    await workspace()
    input('select[aria-label="Project for Sol de Málaga · Copy"]', 'Race Day', 'change')
    await until(() => !button('Open Sol de Málaga · Copy'))
    await action('Open Sol de Málaga')
    await ready()
    assert.equal(width(), '127')
    await workspace()
    await action('Designs')
    await action('Design actions Sol de Málaga · Copy')
    await action('Move to Trash')
    await until(() => !!d.querySelector('.actionsDialog .outline'))
    await action('Move to Trash')
    await until(() => !button('Open Sol de Málaga · Copy'))
    await action('Back to editor')
    await ready()
    console.log(
      'PASS hosted import into project, favorite, rename, duplicate, independent edit, move, trash and pending undo',
    )
  } else {
    await ready()
    assert.equal(width(), '127')
    assert.equal((await read()).cursor, 1)
    await checkBytes()
    await workspace()
    await action('Favorites')
    await until(() => d.querySelectorAll('.desk .design').length === 1)
    assert.equal(d.querySelector<HTMLSelectElement>('.desk select')?.value, 'Verano ñ')
    assert(button('Open Sol de Málaga'))
    await action('Trash')
    await until(() => !!d.querySelector('.desk .design img'))
    await action('Restore Sol de Málaga · Copy')
    await until(() => !button('Restore Sol de Málaga · Copy'))
    await action('Designs')
    await action('Open Sol de Málaga · Copy')
    await ready()
    assert.equal(width(), '201')
    await checkBytes()
    await workspace()
    assert.equal(
      d.querySelector<HTMLSelectElement>('select[aria-label="Project for Sol de Málaga · Copy"]')?.value,
      'Race Day',
    )
    await action('Open Summit Trail Club.svg')
    await ready()
    assert.equal(width(), '165')
    await workspace()
    await action('Open Sol de Málaga')
    await ready()
    assert.equal(width(), '127')
    click('Redo')
    await until(() => width() === '138')
    await ready()
    await checkBytes()
    console.log(
      'PASS fresh native process and editor on relocated SQLite backup, three designs, favorite, restore, original bytes and redo',
    )
  }
}

if (process.argv.includes('--restart')) checkRestart()
