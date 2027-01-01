/**
 * Footnote links in the preview jump to their notes and back (the ids used to
 * carry the "user-content-" prefix twice, so no link had a target).
 */
import { expect, test } from '@playwright/test'

test('a footnote reference scrolls the preview to its note, and back', async ({ page }) => {
  await page.goto('/')
  await expect(page.getByRole('heading', { name: 'MarkdownMate', exact: true })).toBeVisible({ timeout: 30_000 })
  await page.getByRole('button', { name: 'Split' }).click()

  const filler = Array.from({ length: 80 }, (_, i) => `Paragraph ${i + 1}.`).join('\n\n')
  const md = `# Notes\n\nA claim[^src].\n\n${filler}\n\n[^src]: The source of the claim.\n`
  await page.getByRole('button', { name: 'Export' }).click()
  const chooser = page.waitForEvent('filechooser')
  await page.getByRole('menuitem', { name: 'Import (.md or .zip)' }).click()
  await (await chooser).setFiles({ name: 'notes.md', mimeType: 'text/markdown', buffer: Buffer.from(md) })

  const preview = page.locator('.prose').first()
  const note = preview.locator('li', { hasText: 'The source of the claim.' })
  await expect(note).toBeAttached({ timeout: 15_000 })
  await expect(note).not.toBeInViewport()

  await preview.locator('a[data-footnote-ref]').click()
  await expect(note).toBeInViewport()

  await note.locator('a[data-footnote-backref]').click()
  await expect(preview.locator('a[data-footnote-ref]')).toBeInViewport()
})
