import { _electron as electron } from 'playwright-core'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import assert from 'node:assert/strict'
const dir = await mkdtemp(join(tmpdir(), 'gx-smoke-'))
const desktop = await electron.launch({ args: ['.', `--user-data-dir=${dir}`] })
try {
  const win = await desktop.firstWindow()
  win.setDefaultTimeout(10000)
  await win.getByText('How can I help?').waitFor()
  assert(await win.evaluate(async () => (await window.galileo.invoke('status')).desktop))
  assert.equal(await win.evaluate(() => typeof window.require), 'undefined')
  await win.getByRole('button', { name: 'Open calculator' }).click()
  await win.getByLabel('Expression').fill('5*9')
  await win.keyboard.press('Enter')
  assert.equal(await win.getByLabel('Expression').inputValue(), '45')
  await win.getByRole('button', { name: 'Close' }).click()
  const orb = desktop.waitForEvent('window')
  await win.getByRole('button', { name: 'Floating orb' }).click()
  await (await orb).getByRole('button', { name: 'Open GalileoX' }).click()
  await win.getByText('How can I help?').waitFor()
  console.log('Desktop smoke test passed')
} finally {
  await desktop.close()
  await rm(dir, { recursive: true, force: true })
}
