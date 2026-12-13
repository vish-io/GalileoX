import { chromium } from 'playwright-core'
import assert from 'node:assert/strict'
import { preview } from 'vite'
const server = await preview({ preview: { host: '127.0.0.1', port: 4173, open: false } })
const browser = await chromium.launch({
  executablePath: process.env.CHROME_BIN,
  channel: process.env.CHROME_BIN ? undefined : 'chrome',
})
try {
  const page = await browser.newPage()
  page.setDefaultTimeout(8000)
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  const button = (name) => page.getByRole('button', { name, exact: true }).click()
  const expect = (text) => page.getByText(text, { exact: true }).first().waitFor()
  const submit = async (text) => {
    await page.getByLabel('Message GalileoX').fill(text)
    await page.keyboard.press('Enter')
  }
  await page.goto(server.resolvedUrls.local[0])
  await page.evaluate(() => localStorage.clear())
  await page.reload({ waitUntil: 'networkidle' })
  await page.setViewportSize({ width: 480, height: 600 })
  await page.waitForTimeout(500)

  // Overlay renders directly — no onboarding dialog.
  await page.locator('.overlay-shell').waitFor()
  assert(await page.locator('.composer-overlay').isVisible())
  assert(await page.locator('.drag-handle').isVisible())

  // Settings panel auto-opens on first run (no onboarded flag).
  // Enter keys directly in the panel.
  await page.getByLabel('Google API key').fill('test-key-only')
  await page.getByRole('button', { name: 'Save' }).first().click()
  await expect('Key saved.')
  await page.getByLabel('Groq API key').fill('test-groq-key')
  await page.getByRole('button', { name: 'Save' }).nth(1).click()
  await expect('Key saved.')
  await page.getByLabel('Enable cloud requests').check()
  await button('Close')
  await expect('Cloud')

  // Local tools work without keys.
  await submit('Open calculator')
  await page.getByLabel('Expression').fill('7*(2+3)')
  await button('=')
  assert.equal(await page.getByLabel('Expression').inputValue(), '35')
  await button('Close')

  await submit('Open quick note')
  await page.getByPlaceholder('Write a quick note…').fill('session note')
  await button('Close')
  await submit('Open Quick note')
  assert.equal(await page.getByPlaceholder('Write a quick note…').inputValue(), 'session note')
  await button('Close')

  // Math.
  await submit('2 + 3')
  await expect('5')
  await button('Dismiss')

  // Timer.
  await submit('Open timer')
  await button('Start')
  await button('Pause')
  await button('Close')

  // Mock providers.
  let googleRequests = [], groqRequests = []
  await page.route('https://generativelanguage.googleapis.com/**', (route) => {
    if (route.request().method() === 'OPTIONS')
      return route.fulfill({ status: 204, headers: { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*' } })
    const gUrl = route.request().url()
    googleRequests.push(route.request().postDataJSON())
    const isShow = gUrl.includes('generateContent') && !gUrl.includes('stream')
    if (isShow) {
      return route.fulfill({
        headers: { 'Access-Control-Allow-Origin': '*' },
        contentType: 'application/json',
        body: JSON.stringify({ candidates: [{ content: { parts: [{ text: JSON.stringify({ elements: [{ label: 'Save button', description: 'Top-left of the toolbar.', annotation: { type: 'ring', x: 120, y: 45, radius: 28 }, confidence: 0.95, nextStep: 'Click the blue icon to save.' }], summary: 'Save button found' }) }] }, finishReason: 'STOP' }] }),
      })
    }
    return route.fulfill({ headers: { 'Access-Control-Allow-Origin': '*' }, contentType: 'text/event-stream', body: 'data: {"candidates":[{"content":{"parts":[{"text":"Streamed answer"}]},"finishReason":"STOP"}]}\n\n' })
  })
  await page.route('https://api.groq.com/**', (route) => {
    if (route.request().method() === 'OPTIONS')
      return route.fulfill({ status: 204, headers: { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*' } })
    groqRequests.push(route.request().postDataJSON())
    return route.fulfill({ headers: { 'Access-Control-Allow-Origin': '*' }, contentType: 'text/event-stream', body: 'data: {"choices":[{"delta":{"content":"Streamed answer"}}]}\r\n\r\ndata: [DONE]\r\n\r\n' })
  })

  // Ask mode — direct streaming answer.
  await page.locator('.mode-pill-sm').click()
  await page.getByText('Direct answer').click()
  await submit('Explain this')
  await expect('Streamed answer')
  await button('Follow up')
  await submit('More')
  await expect('Streamed answer')
  assert.equal(groqRequests[1].messages.length, 4)
  await button('Dismiss')

  // Show mode — AI-driven annotation.
  page.setDefaultTimeout(8000)
  await page.locator('.mode-pill-sm').click()
  await page.getByText('Annotate screen').click()
  await page.waitForTimeout(300)
  await page.getByRole('button', { name: 'Point and ask' }).click()
  await page.locator('input[type=file]').setInputFiles('public/icon.png')
  await button('Use whole image')
  await page.waitForTimeout(300)
  await page.locator('.send-sm').click()
  await page.waitForTimeout(500)
  await page.getByText('Save button found', { exact: false }).first().waitFor()
  page.setDefaultTimeout(8000)
  assert(googleRequests.some((r) => r.generationConfig?.responseMimeType === 'application/json'))
  await button('Dismiss')

  // Voice input button exists.
  page.setDefaultTimeout(4000)
  await page.getByRole('button', { name: 'Voice' }).click()
  await expect('On-device transcription')
  await button('Close')

  assert.deepEqual(errors, [])
  console.log('Browser flows passed')
} finally {
  await browser.close()
  await server.close()
}
