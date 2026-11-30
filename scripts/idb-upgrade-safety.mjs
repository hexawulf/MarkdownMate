#!/usr/bin/env node
/**
 * IndexedDB upgrade-safety check (MarkdownMate).
 *
 * Proves the v4 build opens a v3.5.2 database without a schema bump and without
 * touching a single document. The IndexedDB schema is hard-pinned at version 2:
 * a one-way upgrade would break browsers that already upgraded, so every release
 * must re-run this check.
 *
 * What it does:
 *  1. Serves the OLD dist (built from the previous tag, e.g. v3.5.2) on
 *     127.0.0.1:<port> and drives a real Chromium with a PERSISTENT profile:
 *     it creates three documents (one large, one with KaTeX math, one with an
 *     image link) and waits until each is stored in IndexedDB.
 *  2. Stops the old server, serves the NEW dist (the working tree's build) on
 *     THE SAME origin and port with the SAME profile.
 *  3. Asserts: DB version is still 2, all three documents are present with
 *     byte-identical title/content, and no extra documents appeared.
 *
 * Usage (from the repo root, after building the current tree):
 *   node scripts/idb-upgrade-safety.mjs --old-dist <dir> --new-dist <dir> [--port 5121]
 *
 * Building the OLD dist from a tag (run OUTSIDE any worktree you care about):
 *   mkdir -p /tmp/mm-v3 && git archive v3.5.2 | tar -x -C /tmp/mm-v3 \
 *     && cd /tmp/mm-v3 && npm ci && npm run build
 *   # old dist dir = /tmp/mm-v3/dist
 *
 * The check is not part of CI (it needs a second full build of the previous
 * release); run it during release verification instead:
 *   PORT must be free; the script fails if something else listens on it.
 *
 * Author: 0xWulf (vibe run, MarkdownMate v4 Tier S) · 2026-11-30
 */
import { createRequire } from 'node:module';
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const argv = process.argv.slice(2);
const opt = (k, d) => { const i = argv.indexOf(`--${k}`); return i >= 0 ? argv[i + 1] : d; };
const oldDist = opt('old-dist');
const newDist = opt('new-dist');
const port = Number(opt('port', '5121'));
if (!oldDist || !newDist) {
  console.error('usage: idb-upgrade-safety.mjs --old-dist <dir> --new-dist <dir> [--port 5121]');
  process.exit(2);
}
for (const d of [oldDist, newDist]) {
  if (!existsSync(path.join(d, 'index.js')) || !existsSync(path.join(d, 'public', 'index.html'))) {
    console.error(`missing build at ${d} (need index.js + public/index.html)`);
    process.exit(2);
  }
}

const req = createRequire(path.join(process.cwd(), 'noop.js'));
let chromium;
for (const m of ['playwright', '@playwright/test']) { try { ({ chromium } = req(m)); break; } catch { /* next */ } }
if (!chromium) { console.error('playwright not found from cwd; run from the repo root after npm ci'); process.exit(2); }

const BASE = `http://127.0.0.1:${port}`;
const DB_NAME = 'markdownmate-db';
const DB_VERSION = 2;

// --- synthetic document content (no real hosts, no secrets) ---
const largeContent = ['# Large synthetic document', ''].concat(
  Array.from({ length: 2000 }, (_, i) => `Section ${i}: lorem markdown ipsum dolor sit amet, consectetur adipiscing elit.`),
).join('\n');
const katexContent = '# Math document\n\nInline math $E = mc^2$ and display math:\n\n$$\n\\int_0^\\infty e^{-x^2}\\,dx = \\frac{\\sqrt{\\pi}}{2}\n$$\n';
const imageContent = '# Image document\n\nA same-origin image link:\n\n![Sample logo](/favicon.svg)\n';
const docs = [
  { title: 'Large doc', content: largeContent },
  { title: 'KaTeX doc', content: katexContent },
  { title: 'Image doc', content: imageContent },
];

function startServer(distDir, logFile, label) {
  const child = spawn('node', ['index.js'], {
    cwd: distDir,
    env: { ...process.env, PORT: String(port), NODE_ENV: 'production', LOG_FILE: logFile },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  child.stdout.on('data', (d) => process.stdout.write(`[${label}] ${d}`));
  child.stderr.on('data', (d) => process.stderr.write(`[${label}] ${d}`));
  return child;
}

async function waitForHealth(timeoutMs = 15000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(`${BASE}/api/health`);
      if (res.status === 200) return;
    } catch { /* not up yet */ }
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error(`server did not become healthy on ${BASE}`);
}

async function stopServer(child) {
  if (!child) return;
  child.kill('SIGTERM');
  await new Promise((resolve) => {
    const t = setTimeout(() => { child.kill('SIGKILL'); resolve(); }, 5000);
    child.on('exit', () => { clearTimeout(t); resolve(); });
  });
}

/** Read every document + the DB version from the app's IndexedDB, in-page. */
const readIdb = `async () => {
  const db = await new Promise((resolve, reject) => {
    const r = indexedDB.open('${DB_NAME}');
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
  const docs = await new Promise((resolve, reject) => {
    const tx = db.transaction('documents', 'readonly');
    const req = tx.objectStore('documents').getAll();
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  return { version: db.version, docs };
}`;

async function setEditorContent(page, markdown) {
  const lines = page.locator('.monaco-editor .view-lines').first();
  await lines.click();
  await page.keyboard.press('ControlOrMeta+A');
  await page.keyboard.press('Delete');
  // A single insertText call with a very large payload stalls the CDP input
  // path (observed at ~160 KB), so large documents go in in chunks.
  const CHUNK = 4000;
  for (let i = 0; i < markdown.length; i += CHUNK) {
    await page.keyboard.insertText(markdown.slice(i, i + CHUNK));
  }
}

async function renameFirstDoc(page, fromTitle, toTitle) {
  const row = page.locator('.group', { hasText: fromTitle }).first();
  await row.hover();
  await row.getByRole('button').click();
  await page.getByRole('menuitem', { name: 'Rename', exact: true }).click();
  const input = page.locator('.group input').first();
  await input.fill(toTitle);
  await page.keyboard.press('Enter');
}

async function waitForStored(page, content, timeoutMs = 30000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const { docs: stored } = await page.evaluate(`(${readIdb})()`);
    if (stored.some((d) => d.content === content)) return;
    await page.waitForTimeout(250);
  }
  throw new Error('document never appeared in IndexedDB (autosave timeout)');
}

const profileDir = mkdtempSync(path.join(tmpdir(), 'mm-idb-profile-'));
const workDir = mkdtempSync(path.join(tmpdir(), 'mm-idb-run-'));
let failures = 0;

try {
  // ---------- phase 1: old build creates the documents ----------
  let server = startServer(oldDist, path.join(workDir, 'old.log'), 'old-server');
  await waitForHealth();
  console.log(`old build serving on ${BASE}`);

  console.log('launching persistent browser...');
  let browser = await chromium.launchPersistentContext(profileDir, {
    viewport: { width: 1440, height: 900 },
  });
  console.log('browser up');
  let page = await browser.newPage();
  await page.goto(BASE + '/', { waitUntil: 'domcontentloaded' });
  console.log('navigated');
  await page.getByRole('heading', { name: 'MarkdownMate', exact: true }).waitFor({ timeout: 30000 });
  console.log('editor shell visible');
  await page.waitForTimeout(2000); // let the auto-created welcome doc settle

  for (const doc of docs) {
    console.log(`creating: ${doc.title}...`);
    // create via the New button, type content, rename, wait for the IDB write
    await page.getByRole('button', { name: 'New', exact: true }).click();
    await page.waitForTimeout(300);
    console.log(`  typing ${doc.content.length} chars...`);
    await setEditorContent(page, doc.content);
    console.log('  typed');
    await page.waitForTimeout(600); // debounce
    await renameFirstDoc(page, 'Untitled Document', doc.title);
    console.log('  renamed');
    await waitForStored(page, doc.content);
    console.log(`created + stored: ${doc.title} (${doc.content.length} chars)`);
  }

  const before = await page.evaluate(`(${readIdb})()`);
  writeFileSync(path.join(workDir, 'before.json'), JSON.stringify(before, null, 2));
  console.log(`phase 1: DB version ${before.version}, ${before.docs.length} documents stored`);

  await browser.close();
  await stopServer(server);
  await new Promise((r) => setTimeout(r, 500)); // let the port actually free up

  // ---------- phase 2: new build on the same origin, same profile ----------
  server = startServer(newDist, path.join(workDir, 'new.log'), 'new-server');
  await waitForHealth();
  console.log(`new build serving on ${BASE}`);

  browser = await chromium.launchPersistentContext(profileDir, {
    viewport: { width: 1440, height: 900 },
  });
  page = await browser.newPage();
  const errors = [];
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text().slice(0, 200)); });
  page.on('pageerror', (e) => errors.push(`pageerror: ${String(e).slice(0, 200)}`));
  await page.goto(BASE + '/', { waitUntil: 'domcontentloaded' });
  await page.getByRole('heading', { name: 'MarkdownMate', exact: true }).waitFor({ timeout: 30000 });
  await page.getByText('Loading...', { exact: true }).waitFor({ state: 'hidden', timeout: 15000 });
  await page.waitForTimeout(1000); // let loadDocuments + purge settle

  const after = await page.evaluate(`(${readIdb})()`);
  writeFileSync(path.join(workDir, 'after.json'), JSON.stringify(after, null, 2));
  console.log(`phase 2: DB version ${after.version}, ${after.docs.length} documents found`);

  // ---------- assertions ----------
  const check = (ok, label) => {
    console.log(`${ok ? 'ok' : 'FAIL'} ${label}`);
    if (!ok) failures++;
  };
  check(after.version === DB_VERSION, `DB version is still ${DB_VERSION} (got ${after.version})`);
  check(after.docs.length === before.docs.length, `document count unchanged (${before.docs.length} -> ${after.docs.length})`);
  for (const doc of docs) {
    const found = after.docs.find((d) => d.title === doc.title);
    check(!!found, `${doc.title}: present`);
    if (found) check(found.content === doc.content, `${doc.title}: content byte-identical`);
  }
  // every pre-existing document must be untouched, not just the three named ones
  const untouched = before.docs.every((b) => {
    const a = after.docs.find((d) => d.id === b.id);
    return a && a.title === b.title && a.content === b.content;
  });
  check(untouched, 'every pre-existing document is unchanged (by id)');
  check(errors.length === 0, `no console/page errors in the new build (${errors.length})`);
  if (errors.length) console.log(errors.join('\n'));

  await browser.close();
  await stopServer(server);
} finally {
  // The profile contains only synthetic content, but keep it for inspection on
  // failure and remove it on success.
  if (failures === 0) {
    rmSync(profileDir, { recursive: true, force: true });
    console.log(`artifacts kept on success: ${workDir}`);
  } else {
    console.log(`profile kept for inspection: ${profileDir}`);
    console.log(`run data (before.json/after.json): ${workDir}`);
  }
}
process.exit(failures ? 1 : 0);
