/**
 * Status bar (v5): the selection word count, the reading time and the
 * save-state button that saves at once.
 */
import { expect, test } from '@playwright/test'

test('the status bar counts selected words and saves on click', async ({ page }) => {
  await page.goto('/')
  await expect(page.getByRole('heading', { name: 'MarkdownMate', exact: true })).toBeVisible({ timeout: 30_000 })
  await expect(page.locator('.monaco-editor').first()).toBeVisible({ timeout: 30_000 })

  const status = page.locator('footer')
  const lines = page.locator('.monaco-editor .view-lines').first()
  await lines.click()
  await page.keyboard.press('ControlOrMeta+A')
  await page.keyboard.press('Delete')
  await page.keyboard.insertText('one two three four five six')
  await expect(status.getByText('6 words', { exact: true })).toBeVisible()
  await expect(status.getByText('< 1 min read')).toBeVisible()

  // Select everything: "6 of 6 words".
  await page.keyboard.press('ControlOrMeta+A')
  await expect(status.getByText('6 of 6 words')).toBeVisible()
  // Collapse the selection: back to the plain count.
  await page.keyboard.press('End')
  await expect(status.getByText('6 words', { exact: true })).toBeVisible()

  // Type, then save at once with the status button instead of waiting.
  await page.keyboard.insertText(' seven')
  const save = status.getByRole('button', { name: /Unsaved changes/ })
  await expect(save).toBeVisible()
  await save.click()
  await expect(status.getByRole('button', { name: /^Saved .* Save now/ })).toBeVisible({ timeout: 2_000 })
})
