/**
 * Two tabs on one document (2027-01-01 audit, LOGIC-002 and LOGIC-003).
 *
 * Both tabs share one IndexedDB and talk over the real BroadcastChannel; none
 * of that is mocked. The pages are never brought to the front: hiding tab A
 * would flush its pending edit before the other tab's change arrives, which
 * hides the race these tests exist for.
 */
import { expect, type Page, test } from '@playwright/test'

async function waitForEditor(page: Page): Promise<void> {
  await expect(page.getByRole('heading', { name: 'MarkdownMate', exact: true })).toBeVisible({
    timeout: 30_000,
  })
  await expect(page.getByText('Loading...', { exact: true })).toBeHidden()
  await expect(page.locator('.monaco-editor').first()).toBeVisible({ timeout: 30_000 })
}

interface StoredDoc {
  id: string
  title: string
  content: string
  isDeleted?: boolean
}

function storedDocs(page: Page): Promise<StoredDoc[]> {
  return page.evaluate(
    () =>
      new Promise<StoredDoc[]>((resolve, reject) => {
        const rq = indexedDB.open('markdownmate-db')
        rq.onerror = () => reject(rq.error)
        rq.onsuccess = () => {
          const all = rq.result.transaction('documents').objectStore('documents').getAll()
          all.onsuccess = () => {
            resolve(all.result as StoredDoc[])
            rq.result.close()
          }
        }
      }),
  )
}

async function appendText(page: Page, text: string): Promise<void> {
  await page.locator('.monaco-editor .view-lines').first().click()
  await page.keyboard.press('ControlOrMeta+End')
  await page.keyboard.insertText(text)
}

test('LOGIC-002: while "Changed in another tab" is open, this tab does not overwrite the other edit', async ({
  context,
}) => {
  const a = await context.newPage()
  await a.goto('/')
  await waitForEditor(a)
  const b = await context.newPage()
  await b.goto('/')
  await waitForEditor(b)

  // A types and does not save: its edit waits for the 500 ms debounce.
  await appendText(a, ' AAA-EDIT')
  // B types and saves at once (Ctrl+S), inside A's debounce window.
  await appendText(b, ' BBB-EDIT')
  await b.keyboard.press('ControlOrMeta+S')

  await expect(a.getByText('Changed in another tab.')).toBeVisible({ timeout: 5_000 })
  // Well past A's debounce: B's edit must still be what is stored.
  await a.waitForTimeout(1_500)
  let [doc] = (await storedDocs(a)).filter((d) => !d.isDeleted)
  expect(doc.content).toContain('BBB-EDIT')
  expect(doc.content).not.toContain('AAA-EDIT')

  // The user decides: keep A's text. Now it is written.
  await a.getByRole('button', { name: 'Keep mine' }).click()
  await expect(a.getByText('Changed in another tab.')).toBeHidden()
  await expect
    .poll(async () => (await storedDocs(a)).find((d) => d.id === doc.id)?.content ?? '', { timeout: 5_000 })
    .toContain('AAA-EDIT')
  ;[doc] = (await storedDocs(a)).filter((d) => !d.isDeleted)
  expect(doc.content).not.toContain('BBB-EDIT')
})

test('LOGIC-003: a document trashed in another tab is not silently edited, and its text can be kept', async ({
  context,
}) => {
  const a = await context.newPage()
  await a.goto('/')
  await waitForEditor(a)
  const b = await context.newPage()
  await b.goto('/')
  await waitForEditor(b)

  // B moves the open document to the trash.
  await b.getByRole('button', { name: 'Actions for Untitled Document' }).first().click()
  await b.getByRole('menuitem', { name: 'Delete', exact: true }).click()
  await b.getByRole('alertdialog').getByRole('button', { name: 'Delete', exact: true }).click()

  // A says so instead of editing a trashed record without a hint.
  const banner = a.getByText('This document was moved to the trash in another tab.')
  await expect(banner).toBeVisible({ timeout: 5_000 })

  // Typing in A does not write into the trashed record.
  await appendText(a, ' TYPED-AFTER-TRASH')
  await a.waitForTimeout(1_200)
  const trashed = (await storedDocs(a)).find((d) => d.isDeleted)
  expect(trashed, 'the trashed record still exists').toBeTruthy()
  expect(trashed!.content).not.toContain('TYPED-AFTER-TRASH')

  // B empties the trash. A must not show an endless "could not save" error.
  await b.getByRole('button', { name: 'Open trash' }).click()
  await b.getByRole('button', { name: 'Empty trash' }).click()
  await a.waitForTimeout(1_200)
  await expect(a.getByText('Could not save your change')).toHaveCount(0)

  // A keeps its text as a new document.
  await a.getByRole('button', { name: 'Save as new document' }).click()
  await expect(banner).toBeHidden()
  await expect
    .poll(
      async () =>
        (await storedDocs(a)).some((d) => !d.isDeleted && d.content.includes('TYPED-AFTER-TRASH')),
      { timeout: 5_000 },
    )
    .toBe(true)
})
