/**
 * 10. Accessibility + CSP health:
 *  - a full working session (editor, preview, documents panel) with ZERO
 *    securitypolicyviolation events and no console errors;
 *  - axe scans for WCAG 2.x A/AA rules in BOTH themes, sampled with theme
 *    transitions disabled (a mid-transition sample once reported phantom
 *    contrast failures on another fleet app);
 *  - no horizontal scroll at 390x844, with and without the documents panel.
 */

import { expect, test } from '@playwright/test'

const SAMPLE = `# Accessibility sample

Text with **bold** and [a link](/editor).

- [x] checked
- [ ] unchecked
`

async function waitForEditor(page: import('@playwright/test').Page) {
  await expect(page.getByRole('heading', { name: 'MarkdownMate', exact: true })).toBeVisible({ timeout: 30_000 })
  await expect(page.getByText('Loading...', { exact: true })).toBeHidden()
}

test.describe('10. CSP + a11y', () => {
  test('a full session raises zero CSP violations and no console errors', async ({ page }) => {
    // In-page collector: the securitypolicyviolation event fires on the
    // document, and Playwright has no page-level event for it.
    await page.addInitScript(() => {
      const violations: string[] = []
      ;(window as unknown as { __cspViolations: string[] }).__cspViolations = violations
      document.addEventListener('securitypolicyviolation', (event) => {
        const e = event as SecurityPolicyViolationEvent
        violations.push(
          `${e.violatedDirective} blocked ${e.blockedURI} at ${e.sourceFile}:${e.lineNumber}`,
        )
      })
    })
    const problems: string[] = []
    page.on('console', (message) => {
      if (message.type() === 'error') problems.push(`console: ${message.text()}`)
    })
    page.on('pageerror', (error) => problems.push(`pageerror: ${error.message}`))

    await page.goto('/')
    await waitForEditor(page)

    // Type in the editor.
    const editorLines = page.locator('.monaco-editor .view-lines').first()
    await editorLines.click()
    await page.keyboard.press('ControlOrMeta+A')
    await page.keyboard.insertText(SAMPLE)

    // Live preview with the content.
    await page.getByRole('button', { name: 'Preview', exact: true }).click()
    await expect(page.getByRole('link', { name: 'a link' })).toBeVisible()

    // Documents panel: create a second document and switch back.
    await page.getByRole('button', { name: 'New', exact: true }).click()
    await expect(page.locator('#documents-panel .group')).toHaveCount(2)
    await page.getByPlaceholder('Search documents...').fill('Accessibility')
    await page.getByPlaceholder('Search documents...').fill('')

    const cspViolations = await page.evaluate(
      () => (window as unknown as { __cspViolations: string[] }).__cspViolations,
    )
    expect(cspViolations, 'no securitypolicyviolation events').toEqual([])
    expect(problems, 'no console or page errors').toEqual([])
  })

  for (const theme of ['light', 'dark'] as const) {
    test(`axe: no WCAG 2 A/AA violations in ${theme} theme`, async ({ page }) => {
      await page.addInitScript((t) => {
        try {
          localStorage.setItem('theme', t)
        } catch {
          /* blocked storage: the app falls back to its default theme */
        }
      }, theme)
      await page.goto('/')
      await waitForEditor(page)
      // Sample on a stable theme: kill every transition/animation first so an
      // in-flight color transition can never be captured mid-way.
      await page.addStyleTag({
        content: '*, *::before, *::after { transition: none !important; animation: none !important; caret-color: transparent; }',
      })
      await page.waitForTimeout(250)

      const { AxeBuilder } = await import('@axe-core/playwright')
      const results = await new AxeBuilder({ page })
        .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
        .analyze()
      const violations = results.violations.map((v) => ({
        id: v.id,
        impact: v.impact,
        nodes: v.nodes.map((n) => n.target.join(' ')),
      }))
      expect(violations, `${theme} theme axe violations`).toEqual([])
    })
  }

  test('no horizontal scroll at 390x844, with and without the documents panel', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 })
    await page.goto('/')
    await waitForEditor(page)

    const noHorizontalScroll = () =>
      page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)
    expect(await noHorizontalScroll(), 'closed panel').toBe(true)

    await page.getByRole('button', { name: 'Documents', exact: true }).click()
    await expect(page.getByPlaceholder('Search documents...')).toBeVisible()
    expect(await noHorizontalScroll(), 'open slide-over panel').toBe(true)

    await page.keyboard.press('Escape')
    expect(await noHorizontalScroll(), 'closed again').toBe(true)
  })
})
