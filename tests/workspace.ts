import assert from 'node:assert/strict'
import type { Harness } from './mcp-host'

// Exercise both entry points against the same real editor, import pipeline and worker.
export async function exerciseWorkspace({ w, click, button, until, files }: Omit<Harness, 'host'>) {
  const d = w.document
  const desk = () => d.querySelector<HTMLDialogElement>('dialog.desk')
  const count = () => d.querySelectorAll('.desk .design').length
  const ready = async () =>
    until(() => !desk()?.open && d.querySelector<HTMLButtonElement>('header .primary')?.disabled === false)
  const open = async () => {
    click('Workspace')
    await until(() => !!desk()?.open)
  }
  const width = () => d.querySelector<HTMLInputElement>('input[aria-label=Width]')?.value
  const input = (selector: string, value: string, event = 'input') => {
    const f = d.querySelector<HTMLInputElement>(selector)
    assert(f, selector)
    f.value = value
    f.dispatchEvent(new w.Event(event, { bubbles: true }))
  }
  const action = (selector: string) => {
    const target = d.querySelector<HTMLButtonElement>(selector)
    assert(target && !target.disabled, selector)
    target.click()
  }
  const search = (q: string) => input('.desk input[type=search]', q)
  const upload = (name: string, text: string) => {
    const f = d.querySelector('input[accept=".mdtf,.svg,.png"]')
    assert(f)
    const blob = new Blob([text])
    Object.defineProperty(f, 'files', {
      value: [{ size: blob.size, name, arrayBuffer: () => blob.arrayBuffer() }],
      configurable: true,
    })
    f.dispatchEvent(new w.Event('change', { bubbles: true }))
  }
  await open()
  assert.equal(count(), 4)
  assert.equal(d.activeElement?.getAttribute('type'), 'search')
  search('xxzz')
  await until(() => count() === 0)
  click('Clear search')
  await until(() => count() === 4)
  click('Open Low Tide.svg')
  await ready()
  assert.equal(width(), '240')
  input('[aria-label=Width]', '127', 'change')
  await open()
  assert.equal(d.querySelector('.desk .info small')?.textContent?.trim(), 'SVG · 127 × 127 mm')
  assert(d.querySelector('.desk [role=status]')?.textContent?.includes('Unsaved changes'))
  click('Projects')
  await until(() => !!d.querySelector('.desk .groups'))
  action('.desk .groups button')
  await until(() => count() === 2)
  click('Open Summit Trail Club.svg')
  await ready()
  assert.equal(width(), '280')
  await open()
  await until(() => count() === 2)
  search('low')
  await until(() => count() === 1)
  click('Open Low Tide.svg')
  await ready()
  assert.equal(width(), '127')
  click('Undo')
  await until(() => width() === '240')
  click('Redo')
  await until(() => width() === '127')
  await open()
  assert.equal(count(), 1)
  assert.equal(d.querySelector<HTMLInputElement>('.desk input[type=search]')?.value, 'low')
  click('Home')
  await until(() => count() === 4)
  click('List')
  await until(() => !!d.querySelector('.gallery.list'))
  click('Grid')
  upload('blocked.svg', '<svg xmlns="http://www.w3.org/2000/svg"><script/></svg>')
  await until(() => !!d.querySelector('.desk [role=alert]')?.textContent?.includes('blocked'))
  assert.equal(count(), 4)
  assert.equal(width(), '127')
  upload(
    'Águila.svg',
    '<svg xmlns="http://www.w3.org/2000/svg" width="60mm" height="90mm"><rect width="100%" height="100%" fill="red"/></svg>',
  )
  await ready()
  assert.equal(width(), '60')
  await open()
  assert.equal(count(), 4)
  assert(button('Open Águila.svg'))
  search('summit')
  await until(() => count() === 1 && !!button('Open Summit Trail Club.svg'))
  click('Clear search')
  await until(() => !!button('All designs'))
  click('All designs')
  await until(() => count() === 5)
  search('aguila')
  await until(() => count() === 1)
  assert.equal(d.querySelector<HTMLSelectElement>('.desk .meta select')?.value, '')
  click('Save project Águila.svg')
  await until(() => files.size === 1)
  const saved = files.get('Águila.mdtf')
  assert(saved)
  assert.equal(
    Buffer.from(await saved.arrayBuffer())
      .subarray(0, 6)
      .toString(),
    'MDTF1\n',
  )
  click('New project')
  await until(() => !!d.querySelector('.desk form'))
  input('.desk form input', ' coast CLUB ')
  await until(() => button('Create')?.disabled === true)
  input('.desk form input', 'Colección 42')
  await until(() => button('Create')?.disabled === false)
  click('Create')
  await until(() => !!button('Import into project'))
  click('Organize existing designs')
  await until(() => count() === 5)
  input('select[aria-label="Project for Águila.svg"]', 'Colección 42', 'change')
  await until(() => d.querySelector('.shortcuts > button:last-child small')?.textContent === '1')
  action('.shortcuts > button:last-child')
  await until(() => count() === 1)
  assert(button('Open Águila.svg'))
  click('Assets')
  await until(() => !!button('Original Low Tide.svg'))
  click('Original Low Tide.svg')
  await ready()
  assert.equal(width(), '240')
  await open()
  assert.equal(count(), 5, 'the new design shares the same original')
  click('Recipes')
  await until(() => !!d.querySelector('.presets button'))
  action('.presets button:last-child')
  await ready()
  assert.equal(width(), '240')
  assert.equal(button('Undo')?.disabled, false)
  await open()
  action('.desk .top button[aria-label="Language"]')
  await until(() => !!button('Inicio'))
  click('Inicio')
  await until(() => count() === 4)
  assert.equal(d.querySelector('.desk h1')?.textContent, 'Diseños recientes')
  click('Volver al editor')
  await ready()
  assert.equal(d.activeElement?.getAttribute('aria-label'), 'Espacio de trabajo')
  console.log(
    'PASS Workspace grid and projects, pending edit, history, import failure, loose SVG, portable copy, original, recipe, filter, ES and focus',
  )
}
