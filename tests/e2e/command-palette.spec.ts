/**
 * Ctrl/Cmd+K command palette (v5): find a document by typing, run commands,
 * rename, and open it from the header on a phone. Real IndexedDB.
 */
import { expect, type Page, test } from '@playwright/test'

async function waitForEditor(page: Page): Promise<void> {
  await expect(page.getByRole('heading', { name: 'MarkdownMate', exact: true })).toBeVisible({ timeout: 30_000 })
  await expect(page.getByText('Loading...', { exact: true })).toBeHidden()
  await expect(page.locator('.monaco-editor').first()).toBeVisible({ timeout: 30_000 })
}

async function seed(page: Page) {
  await page.getByRole('button', { name: 'Export' }).click()
  const chooser = page.waitForEvent('filechooser')
  await page.getByRole('menuitem', { name: 'Import (.md or .zip)' }).click()
  await (await chooser).setFiles([
    { name: 'Meeting notes.md', mimeType: 'text/markdown', buffer: Buffer.from('# Meeting notes\n\nship it\n') },
    { name: 'Reading list.md', mimeType: 'text/markdown', buffer: Buffer.from('# Reading list\n\nbooks\n') },
  ])
  await expect(page.locator('footer').getByText('Reading list')).toBeVisible({ timeout: 15_000 })
}

const palette = (page: Page) => page.getByRole('dialog', { name: 'Command palette' })
const search = (page: Page) => palette(page).getByRole('combobox', { name: 'Search documents and commands' })

test('Ctrl/Cmd+K finds a document by a fuzzy title and opens it', async ({ page }) => {
  const problems: string[] = []
  page.on('pageerror', (e) => problems.push(e.message))
  page.on('console', (m) => {
    if (m.type() === 'error') problems.push(m.text())
  })
  await page.goto('/')
  await waitForEditor(page)
  await seed(page)

  await page.locator('header').click({ position: { x: 300, y: 10 } })
  await page.keyboard.press('ControlOrMeta+K')
  await expect(palette(page)).toBeVisible()
  await search(page).fill('mtg')
  const first = palette(page).getByRole('option').first()
  await expect(first).toHaveText(/Meeting notes/)
  await expect(first).toHaveAttribute('aria-selected', 'true')
  await page.keyboard.press('Enter')
  await expect(palette(page)).toBeHidden()
  await expect(page.locator('footer').getByText('Meeting notes')).toBeVisible()

  // Inside Monaco too: the editor must not swallow Ctrl+K as a chord.
  await page.locator('.monaco-editor .view-lines').first().click()
  await page.keyboard.press('ControlOrMeta+K')
  await expect(palette(page)).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(palette(page)).toBeHidden()

  expect(problems).toEqual([])
})

test('the palette runs commands and renames the open document', async ({ page }) => {
  await page.goto('/')
  await waitForEditor(page)
  await seed(page)

  // Arrow keys move, Enter runs: switch to the dark theme.
  const wasDark = await page.evaluate(() => document.documentElement.classList.contains('dark'))
  await page.getByRole('button', { name: 'Command palette' }).click()
  await search(page).fill('dark light theme')
  await expect(palette(page).getByRole('option').first()).toHaveText(/Switch to (dark|light) theme/)
  await page.keyboard.press('Enter')
  await expect
    .poll(() => page.evaluate(() => document.documentElement.classList.contains('dark')))
    .toBe(!wasDark)

  // View command.
  await page.getByRole('button', { name: 'Command palette' }).click()
  await search(page).fill('preview only')
  await page.keyboard.press('Enter')
  await expect(page.locator('.monaco-editor').first()).toBeHidden()

  // Rename.
  await page.keyboard.press('ControlOrMeta+K')
  await search(page).fill('rename')
  await page.keyboard.press('Enter')
  const title = palette(page).getByRole('textbox', { name: 'New title' })
  await expect(title).toHaveValue('Reading list')
  await title.fill('Books to read')
  await page.keyboard.press('Enter')
  await expect(palette(page)).toBeHidden()
  await expect(page.locator('#documents-panel .group', { hasText: 'Books to read' })).toBeVisible()
})

test('at 390 px the header opens the palette and the page does not scroll sideways', async ({ browser }) => {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } })
  const page = await ctx.newPage()
  await page.goto('/')
  await waitForEditor(page)
  const button = page.getByRole('button', { name: 'Command palette' })
  const box = await button.boundingBox()
  expect(box && box.x >= 0 && box.x + box.width <= 390, 'palette button inside the viewport').toBe(true)
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(1)
  await button.click()
  await expect(palette(page)).toBeVisible()
  // The dialog slides and zooms in; judge where it comes to rest, not a
  // frame of the open animation (CI runners catch it mid-flight).
  await expect
    .poll(
      async () => {
        const pbox = await palette(page).boundingBox()
        return !!pbox && pbox.x >= 0 && pbox.x + pbox.width <= 390
      },
      { message: 'palette inside the viewport once open', timeout: 3_000 },
    )
    .toBe(true)
  await ctx.close()
})

for (const theme of ['light', 'dark'] as const) {
  test(`palette: no WCAG 2 A/AA violations while open (${theme})`, async ({ page }) => {
    await page.addInitScript((t) => {
      try {
        localStorage.setItem('theme', t)
      } catch {
        /* blocked storage */
      }
    }, theme)
    await page.goto('/')
    await waitForEditor(page)
    await page.getByRole('button', { name: 'Command palette' }).click()
    await search(page).fill('e')
    await page.addStyleTag({
      content: '*, *::before, *::after { transition: none !important; animation: none !important; caret-color: transparent; }',
    })
    await page.waitForTimeout(250)
    const { AxeBuilder } = await import('@axe-core/playwright')
    const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze()
    expect(results.violations.map((v) => ({ id: v.id, nodes: v.nodes.map((n) => n.target.join(' ')) }))).toEqual([])
  })
}
