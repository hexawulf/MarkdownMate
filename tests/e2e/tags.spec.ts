/**
 * Tags UI (v5): tag a document, filter the list by a tag, and keep the tags
 * through an Export all -> Import round trip into a fresh browser profile.
 * Real IndexedDB, no mocks.
 */
import { expect, type Page, test } from '@playwright/test'
import { readFileSync } from 'node:fs'

async function waitForEditor(page: Page): Promise<void> {
  await expect(page.getByRole('heading', { name: 'MarkdownMate', exact: true })).toBeVisible({ timeout: 30_000 })
  await expect(page.getByText('Loading...', { exact: true })).toBeHidden()
}

async function importFiles(page: Page, files: { name: string; mimeType: string; buffer: Buffer }[]) {
  await page.getByRole('button', { name: 'Export' }).click()
  const chooser = page.waitForEvent('filechooser')
  await page.getByRole('menuitem', { name: 'Import (.md or .zip)' }).click()
  await (await chooser).setFiles(files)
}

const row = (page: Page, title: string) => page.locator('#documents-panel .group', { hasText: title }).first()

test('tags: add, filter, and survive export and import', async ({ page, browser }) => {
  const problems: string[] = []
  page.on('pageerror', (e) => problems.push(e.message))
  page.on('console', (m) => {
    if (m.type() === 'error') problems.push(m.text())
  })
  await page.goto('/')
  await waitForEditor(page)
  await importFiles(page, [
    { name: 'alpha.md', mimeType: 'text/markdown', buffer: Buffer.from('# Alpha\n\nalpha body\n') },
    { name: 'beta.md', mimeType: 'text/markdown', buffer: Buffer.from('# Beta\n\nbeta body\n') },
  ])
  await expect(row(page, 'alpha')).toBeVisible({ timeout: 15_000 })

  // Tag "alpha" with two tags: Enter adds one, a comma adds the next.
  await row(page, 'alpha').hover()
  await page.getByRole('button', { name: 'Actions for alpha' }).click()
  await page.getByRole('menuitem', { name: 'Edit tags' }).click()
  const dialog = page.getByRole('dialog')
  const input = dialog.getByRole('textbox', { name: 'New tag' })
  await input.fill('work')
  await input.press('Enter')
  await input.pressSequentially('ideas,')
  await expect(dialog.getByRole('list', { name: 'Current tags' }).getByRole('listitem')).toHaveText(['work', 'ideas'])
  await dialog.getByRole('button', { name: 'Save tags' }).click()
  await expect(dialog).toBeHidden()

  const alphaTags = row(page, 'alpha').getByRole('list', { name: 'Tags' }).getByRole('listitem')
  await expect(alphaTags).toHaveText(['work', 'ideas'])

  // Filter by "work": only alpha is listed; "All" brings beta back.
  const filter = page.getByRole('group', { name: 'Filter by tag' })
  await filter.getByRole('button', { name: 'work' }).click()
  await expect(filter.getByRole('button', { name: 'work' })).toHaveAttribute('aria-pressed', 'true')
  await expect(row(page, 'alpha')).toBeVisible()
  await expect(page.locator('#documents-panel .group', { hasText: 'beta' })).toHaveCount(0)
  await filter.getByRole('button', { name: 'All' }).click()
  await expect(row(page, 'beta')).toBeVisible()

  // Search matches tags too.
  await page.getByPlaceholder('Search documents...').fill('idea')
  await expect(row(page, 'alpha')).toBeVisible()
  await expect(page.locator('#documents-panel .group', { hasText: 'beta' })).toHaveCount(0)
  await page.getByPlaceholder('Search documents...').fill('')

  // Export all, import into a fresh profile: the tags come back.
  await page.getByRole('button', { name: 'Export' }).click()
  const download = page.waitForEvent('download')
  await page.getByRole('menuitem', { name: 'Export all (.zip backup)' }).click()
  const zip = readFileSync((await (await download).path())!)

  const fresh = await browser.newContext()
  const other = await fresh.newPage()
  await other.goto('/')
  await waitForEditor(other)
  await importFiles(other, [{ name: 'backup.zip', mimeType: 'application/zip', buffer: zip }])
  await expect(row(other, 'alpha')).toBeVisible({ timeout: 15_000 })
  await expect(row(other, 'alpha').getByRole('list', { name: 'Tags' }).getByRole('listitem')).toHaveText(['work', 'ideas'])
  await other.getByRole('group', { name: 'Filter by tag' }).getByRole('button', { name: 'ideas' }).click()
  await expect(other.locator('#documents-panel .group', { hasText: 'beta' })).toHaveCount(0)
  await fresh.close()

  expect(problems).toEqual([])
})

for (const theme of ['light', 'dark'] as const) {
  test(`tags: no WCAG 2 A/AA violations with chips, filter and editor open (${theme})`, async ({ page }) => {
    await page.addInitScript((t) => {
      try {
        localStorage.setItem('theme', t)
      } catch {
        /* blocked storage: default theme */
      }
    }, theme)
    await page.goto('/')
    await waitForEditor(page)
    await importFiles(page, [{ name: 'gamma.md', mimeType: 'text/markdown', buffer: Buffer.from('gamma body\n') }])
    await expect(row(page, 'gamma')).toBeVisible({ timeout: 15_000 })
    await row(page, 'gamma').hover()
    await page.getByRole('button', { name: 'Actions for gamma' }).click()
    await page.getByRole('menuitem', { name: 'Edit tags' }).click()
    const input = page.getByRole('dialog').getByRole('textbox', { name: 'New tag' })
    await input.fill('reading')
    await input.press('Enter')
    await page.getByRole('button', { name: 'Save tags' }).click()
    await page.getByRole('group', { name: 'Filter by tag' }).getByRole('button', { name: 'reading' }).click()
    // Open the editor again so the dialog is part of the scan.
    await row(page, 'gamma').hover()
    await page.getByRole('button', { name: 'Actions for gamma' }).click()
    await page.getByRole('menuitem', { name: 'Edit tags' }).click()
    await page.addStyleTag({
      content: '*, *::before, *::after { transition: none !important; animation: none !important; caret-color: transparent; }',
    })
    await page.waitForTimeout(250)
    const { AxeBuilder } = await import('@axe-core/playwright')
    const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze()
    expect(results.violations.map((v) => ({ id: v.id, nodes: v.nodes.map((n) => n.target.join(' ')) }))).toEqual([])
  })
}
