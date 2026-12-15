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
    viewport: { width: 1440, height: 900 },
    offline: true,
    acceptDownloads: true,
  })
  page.setDefaultTimeout(20000)
  const errors = []
  page.on('pageerror', (err) => errors.push(err.message))
  page.on('console', (msg) => {
    if (msg.type() === 'error') errors.push(msg.text())
  })
  await page.goto(pathToFileURL(resolve('dist/index.html')).href)
  const button = (name) => page.getByRole('button', { name, exact: true })
  const ready = async () => page.locator('header .primary:enabled').waitFor()
  await ready()
  await mkdir('test-results', { recursive: true })
  await page.screenshot({ path: 'test-results/editor.png' })
  await button('Split').click()
  await page.getByRole('slider', { name: 'Drag to compare' }).press('ArrowRight')
  await button('EN').click()
  await button('Exportar PNG').waitFor()
  await button('ES').click()
  await page.getByLabel('Width', { exact: true }).fill('50.8')
  await page.getByLabel('Width', { exact: true }).press('Enter')
  await ready()
  await button('Export PNG').click()
  const next = page.waitForEvent('download')
  await button('Download PNG').click()
  const file = await next
  const p = await file.path()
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
