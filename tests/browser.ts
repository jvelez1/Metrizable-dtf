// Optional smoke test using an installed Playwright Chromium browser.
import { chromium } from 'playwright'
import { pathToFileURL } from 'node:url'
import { resolve } from 'node:path'
import { mkdir, readFile } from 'node:fs/promises'
import { PNG } from 'pngjs'
import assert from 'node:assert/strict'
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH })
try {
  const page = await browser.newPage({
    viewport: { width: 1280, height: 800 },
    offline: true,
    acceptDownloads: true,
  })
  page.setDefaultTimeout(20000)
  const errors: string[] = []
  page.on('request', (request) => {
    if (/^https?:/.test(request.url())) errors.push(request.url())
  })
  page.on('pageerror', (err) => errors.push(err.message))
  page.on('console', (msg) => {
    if (msg.type() === 'error') errors.push(msg.text())
  })
  await page.goto(pathToFileURL(resolve('dist/index.html')).href)
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  const ready = async () => page.locator('header .primary:enabled').waitFor()
  await page.locator('header .primary:enabled, .canvasError').first().waitFor()
  assert.deepEqual(await page.locator('.canvasError').allTextContents(), [])
  await page.evaluate(() => document.fonts.ready.then(() => undefined))
  assert(await page.evaluate(() => [...document.fonts].some(
    (font) => font.family.includes('Inter') && font.status === 'loaded',
  )))
  await mkdir('test-results', { recursive: true })
  await page.screenshot({ path: 'test-results/editor.png' })
  await page.keyboard.press('Tab')
  assert(await button('Import').evaluate((el) =>
    el.matches(':focus-visible') && getComputedStyle(el).outlineStyle !== 'none',
  ))
  assert.equal(await page.locator('.rule:visible').count(), 2)
  const sheet = page.locator('.sheet')
  const box = async () => {
    const found = await sheet.boundingBox()
    assert(found, 'the sheet must be laid out')
    return found
  }
  const fit = await box()
  await page.mouse.move(fit.x + fit.width / 2, fit.y + fit.height / 2)
  await page.mouse.down()
  await page.mouse.move(fit.x + fit.width / 2 + 40, fit.y + fit.height / 2)
  await page.mouse.up()
  assert(Math.abs((await box()).x - fit.x - 40) < 1)
  await page.keyboard.press('f')
  assert(Math.abs((await box()).x - fit.x) < 1)
  await button('Zoom in').click()
  assert((await box()).width > fit.width)
  await page.keyboard.press('1')
  await ready()
  assert.equal((await page.locator('.zoom').innerText()).trim(), '100%')
  await page.keyboard.press('f')
  await button('Split').click()
  await page.getByRole('slider', { name: 'Drag to compare' }).press('ArrowRight')
  await button('EN').click()
  await button('Importar').waitFor()
  await button('Verificación').waitFor()
  await button('Exportar PNG').click()
  await button('Cancelar').click()
  const frequency = page.getByLabel('Frecuencia', { exact: true })
  await frequency.fill('150')
  await frequency.press('Enter')
  const alert = page.locator('.canvasError')
  await alert.waitFor()
  const spanish = await alert.innerText()
  assert.match(spanish, /LPI/)
  assert(await button('Exportar PNG').isDisabled())
  await button('ES').click()
  assert.notEqual(await alert.innerText(), spanish)
  await page.keyboard.press('Control+z')
  await alert.waitFor({ state: 'hidden' })
  await ready()
  await page.getByLabel('Width', { exact: true }).fill('50.8')
  await page.getByLabel('Width', { exact: true }).press('Enter')
  await ready()
  await button('Export PNG').click()
  const next = page.waitForEvent('download')
  await button('Download PNG').click()
  const file = await next
  const p = await file.path()
  assert(p, 'the download must have a local path')
  const image = PNG.sync.read(await readFile(p))
  assert.equal(image.width, 600)
  assert.equal(image.height, 686)
  await page.locator('input[accept=".png,.svg"]').setInputFiles(p)
  await button('Replace').click()
  await ready()
  await page.getByText('Sample', { exact: true }).waitFor({ state: 'hidden' })
  assert.deepEqual(errors, [])
  console.log('PASS browser opened offline, rendered SVG, changed sizes, downloaded and imported PNG')
} finally {
  await browser.close()
}
