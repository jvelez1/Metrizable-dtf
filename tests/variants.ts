import assert from 'node:assert/strict'
import { PNG } from 'pngjs'
import type { Harness } from './mcp-host'

export async function exerciseVariants({
  w,
  click,
  button,
  files,
  until,
  host,
}: Omit<Harness, 'host'> & Partial<Pick<Harness, 'host'>>) {
  const d = w.document
  const panel = () => d.querySelector('dialog[open][aria-label=Variants]')
  const width = () => d.querySelector<HTMLInputElement>('[aria-label=Width]')?.value
  const ready = async () => until(() => !panel() && button('Variants')?.disabled === false)
  const input = (label: string, value: string, event = 'input') => {
    const field = d.querySelector<HTMLInputElement>('[aria-label="' + label + '"]')
    assert(field, label)
    field.value = value
    field.dispatchEvent(new w.Event(event, { bubbles: true }))
  }
  const action = async (label: string) => {
    await until(() => button(label)?.disabled === false)
    click(label)
  }
  async function create(name: string) {
    await action('Variants')
    await until(() => !!panel())
    if (button('New variant')) await action('New variant')
    await until(() => !!d.querySelector('[aria-label="Variant name"]'))
    input('Variant name', name)
    await action('Create and edit')
    await ready()
    assert.equal(d.querySelector('.filename strong')?.textContent, name)
  }
  async function output() {
    files.clear()
    await action('Download PNG')
    await until(() => files.size === 1)
    const file = files.get('Rose_25.4mm_300ppi.png')
    assert(file, [...files.keys()].join(','))
    const bytes = Buffer.from(await file.arrayBuffer())
    assert.equal(PNG.sync.read(bytes).width, 300)
    return bytes
  }

  await ready()
  await create('Rose')
  input('Width', '25.4', 'change')
  await until(() => width() === '25.4')
  await action('Effects')
  await action('Gold')
  await ready()
  await action('Prepare')
  await action('Export PNG')
  const expected = await output()
  if (host) {
    input('Recipe name', 'Reference')
    await action('Save recipe')
    await until(() => !!w.localStorage.getItem('romy-dtf-recipes'))
  }
  await create('Silver')
  assert.equal(width(), '25.4')
  input('Width', '50.8', 'change')
  await until(() => width() === '50.8')
  await action('Effects')
  await action('Chrome')
  await ready()
  await action('Prepare')
  if (host) {
    await action('Black')
    input('Recipe name', 'Reference')
    await action('Save recipe')
    await until(() => w.localStorage.getItem('romy-dtf-recipes')?.includes('"black":true') === true)
  }
  await action('Variants')
  await until(() => panel()?.querySelectorAll('canvas').length === 2)
  const select = d.querySelector<HTMLSelectElement>('[aria-label="Compare with"]')
  assert(select)
  assert.equal(select.options.length, 2)
  const rose = [...select.options].find((o) => o.textContent === 'Rose')
  assert(rose)
  if (select.value !== rose.value) input('Compare with', rose.value, 'change')
  await until(() => button('Review PNG Rose')?.disabled === false)
  assert.deepEqual(
    [...d.querySelectorAll('dialog[open] canvas')].map(
      (c) => c.getAttribute('style')?.match(/width: ([\d.]+)%/)?.[1],
    ),
    ['100', '50'],
  )
  panel()?.querySelector<HTMLButtonElement>('[aria-label=Paper]')?.click()
  await until(() => panel()?.querySelectorAll('.frame.paper').length === 2)
  await action('New variant')
  input('Variant name', ' rose ')
  await until(() => button('Create and edit')?.disabled === true)
  await action('Review PNG Rose')
  await until(() => !panel() && width() === '25.4')
  assert.equal(d.querySelector('dialog[open] strong')?.textContent, 'Rose')
  assert.deepEqual(await output(), expected)
  await action('Variants')
  await action('Edit Silver')
  await ready()
  assert.equal(width(), '50.8')
  await action('Undo')
  if (host) await action('Undo')
  await action('Undo')
  await until(() => width() === '25.4')
  await action('Variants')
  await action('Edit Rose')
  await ready()
  await action('Export PNG')
  assert.deepEqual(await output(), expected)
  if (host) {
    const headers = { Authorization: 'Bearer fixture' }
    const current = await host.request('/api/current', { headers })
    const rev = new DataView(await current.arrayBuffer()).getBigUint64(0, true)
    const url = '/api/library/' + rev
    const rows = (await (await host.request(url, { headers })).json()) as {
      items: { id: number; label: string; asset: number }[]
    }
    const silver = rows.items.find((row) => row.label === 'Silver')
    assert(silver && silver.asset != null)
    assert.equal(silver.asset, rows.items.find((row) => row.label === 'Rose')?.asset)
    await action('Variants')
    await until(() => button('Review PNG Silver')?.disabled === false)
    const changed = await host.request(url + '/rename/' + silver.id, {
      headers,
      method: 'POST',
      body: 'Renamed',
    })
    assert(changed.ok)
    files.clear()
    await action('Review PNG Silver')
    await until(() => !!panel()?.querySelector('[role=alert]'))
    assert.equal(files.size, 0)
    assert.equal(width(), '25.4')
    assert.equal(d.querySelector('.filename strong')?.textContent, 'Rose')
  }
  console.log(
    'PASS',
    host ? 'SQLite' : 'file mode',
    'named variants, shared scale and background, isolated undo and chosen PNG',
  )
}
