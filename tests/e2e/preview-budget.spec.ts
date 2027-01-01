/**
 * INJECTION-001 (2027-01-01 audit): a document whose markdown takes tens of
 * seconds to parse (100 KB of "*a" took ~50 s) used to freeze the tab on every
 * load, because the preview rendered on the main thread and the document is
 * reopened on reload. The preview now renders in a worker with a time budget.
 * This test drives the production build in a real browser: the preview must
 * give up with a notice, and the page must stay responsive the whole time.
 */
import { expect, type Page, test } from '@playwright/test'

async function waitForEditor(page: Page): Promise<void> {
  await expect(page.getByRole('heading', { name: 'MarkdownMate', exact: true })).toBeVisible({
    timeout: 30_000,
  })
  await expect(page.getByText('Loading...', { exact: true })).toBeHidden()
}

/** Longest main-thread stall over `ms`, measured with a 50 ms heartbeat. */
async function longestStall(page: Page, ms: number): Promise<number> {
  return page.evaluate(
    (duration) =>
      new Promise<number>((resolve) => {
        let worst = 0
        let last = performance.now()
        const end = last + duration
        const tick = () => {
          const now = performance.now()
          worst = Math.max(worst, now - last)
          last = now
          if (now < end) setTimeout(tick, 50)
          else resolve(worst)
        }
        setTimeout(tick, 50)
      }),
    ms,
  )
}

test('a pathological document shows a notice instead of freezing the tab', async ({ page }) => {
  test.setTimeout(90_000)
  const problems: string[] = []
  page.on('pageerror', (error) => problems.push(error.message))

  await page.goto('/')
  await waitForEditor(page)
  await page.getByRole('button', { name: 'Split' }).click()

  // The attack path: someone hands the user a .md file and they import it.
  // ~100 KB of unmatched emphasis markers (took ~50 s on the main thread).
  // Typing it in would mostly measure Monaco, so it goes through Import.
  await page.getByRole('button', { name: 'Export' }).click()
  const chooser = page.waitForEvent('filechooser')
  await page.getByRole('menuitem', { name: 'Import (.md or .zip)' }).click()
  await (await chooser).setFiles({
    name: 'crafted.md',
    mimeType: 'text/markdown',
    buffer: Buffer.from('*a'.repeat(50_000)),
  })

  // While the worker grinds, the main thread keeps running.
  const stall = await longestStall(page, 3000)
  expect(stall, 'longest main-thread stall while the preview renders (ms)').toBeLessThan(1000)

  await expect(page.getByText('This document is too complex to preview.')).toBeVisible({ timeout: 20_000 })

  // The rest of the page still answers: open and close the Help dialog.
  await page.getByRole('button', { name: 'Help' }).click()
  await expect(page.getByRole('dialog')).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.getByRole('dialog')).toBeHidden()

  // The document is now the most recent one, so a reload opens it again.
  // That reload must not freeze either.
  await page.reload()
  await waitForEditor(page)
  expect(await longestStall(page, 3000), 'stall after reload (ms)').toBeLessThan(1000)
  await expect(page.getByText('This document is too complex to preview.')).toBeVisible({ timeout: 20_000 })

  // Replacing the text brings the preview back.
  await page.locator('.monaco-editor .view-lines').first().click()
  await page.keyboard.press('ControlOrMeta+A')
  await page.keyboard.press('Delete')
  await page.keyboard.insertText('# Back to normal\n')
  await expect(page.locator('.prose h1', { hasText: 'Back to normal' })).toBeVisible({ timeout: 15_000 })
  await expect(page.getByText('This document is too complex to preview.')).toBeHidden()

  expect(problems).toEqual([])
})
