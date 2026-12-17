import { chromium } from 'playwright'
import { pathToFileURL } from 'node:url'
import { resolve } from 'node:path'
import { readFile } from 'node:fs/promises'
import { PNG } from 'pngjs'
import assert from 'node:assert/strict'

const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH })
try {
  const page = await browser.newPage({
    offline: true,
    acceptDownloads: true,
    viewport: { width: 1440, height: 850 },
  })
  const errors: string[] = []
  page.setDefaultTimeout(20000)
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('request', (r) => {
    if (/^https?:/.test(r.url())) errors.push(r.url())
  })
  await page.goto(pathToFileURL(resolve('dist/index.html')).href)
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  const field = (name: string) => page.getByLabel(name, { exact: true })
  const dialog = page.getByRole('dialog', { name: 'Garment Studio' })
  async function file(label: string) {
    const download = page.waitForEvent('download')
    await button(label).click()
    const result = await download
    return { name: result.suggestedFilename(), bytes: await readFile(await result.path()) }
  }
  async function print() {
    await button('Export PNG').click()
    return (await file('Download PNG')).bytes
  }
  const original = await print()
  await button('Garment Studio').click()
  await dialog.getByText('Fits 450 × 500 mm').waitFor()
  assert.equal(await field('Print width').inputValue(), '280')
  assert.equal(await field('Below collar').inputValue(), '80')
  assert(
    await dialog
      .locator('.garment-row')
      .evaluateAll((rows) => rows.length === 3 && rows.every((r) => r.clientWidth > 200)),
  )
  const dark = await file('Download mockup')
  assert.match(dark.name, /_mockup_M_17191e.png$/)
  await button('Left sleeve').click()
  const combined = await file('Download mockup')
  assert.notDeepEqual(combined.bytes, dark.bytes)
  await field('Design for area').selectOption('design--2')
  await dialog.getByText('Saved as an independent copy in this garment.').waitFor()
  const flower = await file('Download print PNG')
  assert.match(flower.name, /Dalia_left_65mm_300ppi.png$/)
  assert.equal(PNG.sync.read(flower.bytes).width, 768)
  const mixed = await file('Download mockup')
  assert.notDeepEqual(mixed.bytes, combined.bytes)
  await button('Back').click()
  await dialog.getByText('Inside back panel').waitFor()
  await button('Front').click()
  assert.deepEqual((await file('Download mockup')).bytes, mixed.bytes)
  await button('Left sleeve').click()
  await button('Remove print').click()
  assert.deepEqual((await file('Download mockup')).bytes, dark.bytes)
  await button('Back').click()
  await button('Remove print').click()
  const image = PNG.sync.read(dark.bytes)
  assert.equal(image.width, 1254)
  assert.equal(image.data[3], 0)
  await button('Guides').click()
  const guide = dialog.locator('.marks rect')
  assert.equal(await guide.getAttribute('width'), '420')
  assert.equal(await guide.getAttribute('y'), '362')
  assert.deepEqual((await file('Download mockup')).bytes, dark.bytes)
  const box = await guide.boundingBox()
  assert(box)
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
  await page.mouse.down()
  await page.mouse.move(box.x + box.width, box.y + box.height / 2)
  await page.mouse.up()
  await dialog.getByText('Outside front panel').waitFor()
  await button('Center artwork').click()
  await button('L').click()
  await dialog.getByRole('button', { name: 'White', exact: true }).click()
  const light = await file('Download mockup')
  assert.match(light.name, /_mockup_L_f7f5ec.png$/)
  assert.notDeepEqual(light.bytes, dark.bytes)
  await field('Garment type').selectOption('hood-1')
  await button('XXL').click()
  await button('Back').click()
  await dialog.getByText('Inside back panel').waitFor()
  await field('Below hood').fill('-20')
  await field('Below hood').press('Enter')
  await dialog.locator('.checks').getByText('The hood covers this area.').waitFor()
  await button('Left sleeve').click()
  await dialog.getByText('Inside sleeve').waitFor()
  const left = await guide.boundingBox()
  assert(left)
  await button('Right sleeve').click()
  await button('Download mockup').click({ trial: true })
  const right = await guide.boundingBox()
  assert(right && right.x < left.x)
  await button('Front hem').click()
  await dialog.locator('.checks').getByText('Check the kangaroo pocket.').waitFor()
  await button('Back hem').click()
  await dialog.getByText('Inside back panel').waitFor()
  assert.equal(await field('Above hem').inputValue(), '95')
  await field('Garment type').selectOption('crew-front-1')
  await button('L').click()
  await button('Front').click()
  await button('Apply placement').click()
  assert.deepEqual(await print(), original)
  await button('Garment Studio').click()
  assert.equal(await button('L').getAttribute('aria-pressed'), 'true')
  await field('Print width').fill('2000')
  await field('Print width').press('Enter')
  await dialog.getByRole('alert').waitFor()
  assert(await button('Apply placement').isDisabled())
  await button('Reset placement').click()
  await dialog.getByText('Fits 450 × 500 mm').waitFor()
  await page.keyboard.press('Escape')
  await button('Undo').click()
  await button('Garment Studio').click()
  assert.equal(await button('M').getAttribute('aria-pressed'), 'true')
  await page.setViewportSize({ width: 390, height: 780 })
  assert(await dialog.evaluate((el) => el.scrollWidth <= el.clientWidth + 1))
  assert.deepEqual(errors, [])
  console.log(
    'PASS Garment Studio placement, checks, mockup, recovery, undo and byte-identical production PNG',
  )
} finally {
  await browser.close()
}
