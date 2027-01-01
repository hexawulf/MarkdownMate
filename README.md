# MarkdownMate

**A fast, local-first Markdown editor with live preview. Your documents stay in your browser.**

<div align="center">
  <img src="https://img.shields.io/badge/version-5.0.0-blue" alt="v5.0.0" />
  <img src="https://img.shields.io/badge/node-%E2%89%A522-339933?logo=node.js&logoColor=white" alt="Node 22+" />
  <img src="https://img.shields.io/badge/React-19-61DAFB?logo=react&logoColor=black" alt="React 19" />
  <img src="https://img.shields.io/badge/TypeScript-6-3178C6?logo=typescript&logoColor=white" alt="TypeScript" />
  <img src="https://img.shields.io/badge/Vite-8-646CFF?logo=vite&logoColor=white" alt="Vite 8" />
  <a href="https://github.com/hexawulf/MarkdownMate/actions"><img src="https://github.com/hexawulf/MarkdownMate/actions/workflows/ci.yml/badge.svg" alt="CI" /></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-green" alt="MIT License" /></a>
</div>

<p align="center"><strong>Live:</strong> <a href="https://markdownmate.org">markdownmate.org</a></p>

![MarkdownMate in split view: Monaco editor on the left, rendered preview with a task list, table and code block on the right](docs/screenshots/editor-interface.png)

---

## Contents

- [Overview](#overview)
- [Features](#features)
- [Your data](#your-data)
- [Keyboard shortcuts](#keyboard-shortcuts)
- [Quick start](#quick-start)
- [Scripts](#scripts)
- [Testing](#testing)
- [Project layout](#project-layout)
- [Deployment](#deployment)
- [Privacy and security](#privacy-and-security)
- [Tech stack](#tech-stack)
- [Version history](#version-history)
- [Contributing](#contributing)
- [License](#license)

---

## Overview

MarkdownMate is a single-user Markdown editor for notes and writing. It runs in the browser and stores every document in the browser's IndexedDB. There are no accounts, no cloud sync and no tracking. The small Express server only delivers the app.

You write in Monaco, the editor from VS Code. The preview renders GitHub Flavored Markdown, KaTeX math and highlighted code as you type.

## Features

**Writing**

- Monaco editor with Markdown highlighting. **Settings** (font size 10–24 px, word wrap, line numbers, minimap, sync scroll, theme) are remembered per browser.
- Three views: **Editor**, **Split** (50/50) and **Preview**. The editor keeps its undo history when you switch views.
- **Sync scroll** in Split view: the editor and preview scroll together, in both directions, tracking by source line. Turn it off in **Settings → Sync scroll** (on by default).
- GitHub Flavored Markdown: tables, task lists, strikethrough, fenced code blocks.
- Math with KaTeX: inline `$...$` and block `$$...$$`.
- Syntax highlighting in code blocks (Prism).
- Remote images over `https://` show in the preview.
- Status bar with word count (and the selection's), reading time, characters, cursor position (Ln, Col) and the save state, which saves at once when clicked.
- The preview renders in a background worker; a document that takes more than 4 seconds shows a notice instead of freezing the tab.
- Light and dark theme.

**Documents**

- Create, rename, duplicate and search documents. The last edited document moves to the top of the list, with a one-line text preview.
- **Tags:** add them from a document's menu (**Edit tags**), see them as chips, and filter the list by one. Search matches tags too.
- **Command palette:** `Ctrl/Cmd + K` finds a document by typing part of its title and runs common commands.
- **Autosave** 500 ms after you stop typing, or save at once with `Ctrl/Cmd + S`.
- **Trash:** deleted documents go to the trash. Restore them, delete them forever or empty the trash. Items older than 30 days are removed automatically.
- **Two tabs, one document:** tabs stay in sync. If the other tab saved a change while you have unsaved edits, a banner asks you to **Reload** or **Keep mine**, so no edit is lost silently.

**Export and backup**

- Export the open document as Markdown (`.md`), as a self-contained HTML file (CSS, math and highlighting inlined), or print it to PDF with a print stylesheet.
- **Export all:** download every document as one `.zip` file (Markdown files plus a `manifest.json`).
- **Import** a `.md` file or a `.zip` backup, in any browser.

## Your data

- Documents live in this browser's IndexedDB (database `markdownmate-db`). They are not sent to the server.
- The app asks the browser for **persistent storage**. The About dialog shows if the browser granted it. If it did not, the browser may clear the data when disk space runs low.
- Clearing site data, using a private window or changing browsers means a different (or empty) document list. Use **Export all** regularly to keep a backup.
- Version 3.2.0 upgrades the database from schema version 1 to version 2 and keeps every document. After the upgrade, older app versions cannot open the database again.
- If MarkdownMate is open in another tab or window while a new version upgrades the database, the new tab asks you to close the other one. It continues by itself as soon as you do. No document is lost.

## Keyboard shortcuts

| Shortcut       | Action                  |
| -------------- | ----------------------- |
| `Ctrl/Cmd + S` | Save the document now   |
| `Ctrl/Cmd + E` | Export as Markdown      |
| `Ctrl/Cmd + /` | Show the shortcuts help |
| `Ctrl/Cmd + K` | Command palette         |

Inside the editor, the usual Monaco shortcuts work too, for example `Ctrl/Cmd + Z` (undo) and `Ctrl/Cmd + F` (find).

## Quick start

You need **Node.js 22 or later** and npm.

```bash
git clone https://github.com/hexawulf/MarkdownMate.git
cd MarkdownMate
npm ci
npm run dev          # http://localhost:5004 with Vite hot reload
```

Production build:

```bash
npm run build        # client → dist/public, server → dist/index.js
npm start            # NODE_ENV=production node dist/index.js
```

Configuration is small. Copy `.env.example` to `.env` if you want to change it (the server loads `.env` with dotenv):

| Variable   | Default                          | Purpose                     |
| ---------- | -------------------------------- | --------------------------- |
| `PORT`     | `5004`                           | Port to listen on           |
| `NODE_ENV` | `production`                     | `production` serves `dist/`; only `npm run dev` uses `development` |
| `HOST`     | `127.0.0.1`                      | Interface to listen on      |
| `LOG_FILE` | `~/logs/markdownmate.log`        | Winston log file            |

## Scripts

| Script                  | What it does                                              |
| ----------------------- | --------------------------------------------------------- |
| `npm run dev`           | Express + Vite dev server with hot reload                 |
| `npm run build`         | Clean `dist/`, build the client, bundle the server        |
| `npm start`             | Run the production build                                  |
| `npm test`              | Run the Vitest suite once                                 |
| `npm run test:watch`    | Run Vitest in watch mode                                  |
| `npm run test:coverage` | Run the tests with V8 coverage                            |
| `npm run test:e2e`      | Playwright browser smoke test against the production build |
| `npm run test:e2e:live` | Run only the read-only `@live` tests against markdownmate.org |
| `npm run test:idb-upgrade` | IndexedDB upgrade-safety check: builds old/new dists, proves the DB stays at version 2 with every document intact (see `scripts/idb-upgrade-safety.mjs`; run during release verification) |
| `npm run lint`          | ESLint                                                    |
| `npm run lint:fix`      | ESLint with automatic fixes                               |
| `npm run typecheck`     | TypeScript check (`tsc --noEmit`)                         |

CI (GitHub Actions, Node 24) runs type check, lint, unit tests, build and the
Playwright browser smoke test on pushes to `main` and on pull requests.

## Testing

Two layers:

- **Unit tests** — Vitest with `fake-indexeddb` and React Testing Library, for
  the store, the IndexedDB migration, autosave, the markdown pipeline, the zip
  backup and the server routes/headers. Run `npm test`.
- **End-to-end** — a Playwright smoke test (headless Chromium) that drives the
  **production build** (`node dist/index.js`), so it covers the parts no unit
  test can: rendering under the real helmet CSP, the KaTeX + Prism output,
  IndexedDB persistence across a reload, the trash, the zip backup round-trip,
  two-tab `BroadcastChannel` sync and the schema-upgrade handling.

Run the e2e suite locally (it builds and starts the server for you):

```bash
npm run test:e2e
```

First run only, to fetch the pinned browser:

```bash
npx playwright install chromium
```

A small read-only subset is tagged `@live` (load, render, headers) and can run
against the deployed site without writing any document:

```bash
npm run test:e2e:live   # targets https://markdownmate.org
```

## Project layout

```text
client/src/
  pages/Editor.tsx       Main screen: views, menus, tab-sync banner
  modules/editor/        Monaco pane, preview, status bar
  modules/about/         About dialog
  components/            Documents sidebar (incl. trash), shared UI
  stores/                Zustand store + IndexedDB (schema, migration, broadcast)
  lib/                   Markdown pipeline, autosave, export, zip backup
  monaco-workers.ts      Local Monaco workers (no CDN)
server/
  app.ts                 Express app, Helmet CSP
  static.ts              Static files and cache headers
  index.ts               Entry point
docs/                    Screenshots and archived design notes
scripts/                 Build helpers and performance measurements
```

## Deployment

MarkdownMate runs under pm2, behind nginx with TLS.

```bash
git pull --ff-only origin main
npm ci
npm run build
pm2 restart markdownmate      # first time: pm2 start ecosystem.config.cjs && pm2 save
```

`ecosystem.config.cjs` runs `dist/index.js` directly on port 5004 in production mode. A health check is at `/api/health`.

Example nginx server block:

```nginx
server {
    listen 443 ssl http2;
    server_name markdown.example.com;

    ssl_certificate     /etc/letsencrypt/live/markdown.example.com/fullchain.pem;
    ssl_certificate_key /etc/letsencrypt/live/markdown.example.com/privkey.pem;

    location / {
        proxy_pass http://127.0.0.1:5004;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
    }
}
```

The app already sends its own cache headers (long-lived for hashed assets, `no-cache` for `index.html`) and its own security headers. Do not add a second `X-Frame-Options` or CSP in nginx.

Get a certificate with `sudo certbot --nginx -d markdown.example.com`.

## Privacy and security

- **No accounts, cookies, analytics or tracking.** Documents never leave the browser.
- **Sanitised preview:** `rehype-sanitize` removes unsafe HTML before rendering.
- **Strict Content Security Policy** (Helmet): scripts only from the app itself, no `eval`, no outside connections, Monaco workers from the app itself.
- **Images:** the CSP allows images from `https://` hosts, so remote images in your Markdown load from those hosts. Plain `http://` images are blocked. Images in `data:` URLs also work.
- **No CDN:** all code, fonts and Monaco workers are bundled with the app.
- The server bundle and source maps are not served to the public.

## Tech stack

- **Frontend:** React 19, TypeScript 6, Vite 8, Tailwind CSS 4, Radix UI (shadcn/ui style), Lucide icons, Wouter
- **Editor:** Monaco Editor (ESM build, local workers)
- **State and storage:** Zustand, IndexedDB via `idb`, `BroadcastChannel` for tab sync
- **Markdown:** unified, remark-parse, remark-gfm, remark-math, remark-rehype, rehype-katex, rehype-prism-plus, rehype-sanitize, rehype-stringify
- **Export:** JSZip (loaded only when needed), FileSaver
- **Server:** Express 5, Helmet, Winston, dotenv
- **Tooling:** Vitest, Testing Library, fake-indexeddb, ESLint 10, esbuild

## Version history

See [CHANGELOG.md](CHANGELOG.md) for the full history.

| Version   | Date       | Highlights                                                                                                                 |
| --------- | ---------- | -------------------------------------------------------------------------------------------------------------------------- |
| [**5.0.0**](https://github.com/hexawulf/MarkdownMate/blob/main/CHANGELOG.md#500---2027-01-01) | 2027-01-01 | Tags, Ctrl/Cmd+K command palette, Settings dialog, one-row phone header; preview in a time-boxed worker; import data-loss and cross-tab fixes; security audit (all high, medium and low findings fixed) |
| [**4.0.1**](https://github.com/hexawulf/MarkdownMate/blob/main/CHANGELOG.md#401---2026-12-26) | 2026-12-26 | Fix: Mac zip files import without extra `._` documents; cleaner export file names; DOMPurify override 3.5.1 (lockfile only, see the changelog correction); helmet 9, TypeScript 6 |
| [**4.0.0**](https://github.com/hexawulf/MarkdownMate/blob/main/CHANGELOG.md#400---2026-11-30) | 2026-11-30 | React 19, Express 5, Tailwind 4, security audit fixes, attested releases, IndexedDB upgrade-safety check |
| **3.5.2** | 2026-11-29 | Fix: a deleted document no longer reappears in the list when its pending autosave runs |
| **3.5.1** | 2026-11-23 | Teal favicons & accent palette, UI contrast/toolbar/mobile/print fixes, dead-code removal (-1,091 LOC), doc alignment |
| **3.5.0** | 2026-11-22 | Vite 8, Monaco 0.57 (worker import fixed for its new exports map), DOMPurify 3.4.18; dependency updates |
| **3.4.0** | 2026-11-19 | Sync scroll between editor and preview in Split view (toggle in Settings); dev-server CSP and Windows build fixed |
| **3.3.1** | 2026-11-19 | Phone layout: the document list is a slide-over panel; each security header sent once; 0 audit findings                 |
| **3.3.0** | 2026-11-19 | Browser smoke test in CI (incl. the stuck-upgrade case), KaTeX 0.19, sidebar syncs across tabs                           |
| **3.2.1** | 2026-11-18 | Fix: no endless "Loading…" when an older MarkdownMate tab is still open during the upgrade                                 |
| **3.2.0** | 2026-11-18 | Trash, Export all / Import, persistent storage, tab sync, undo across views, remote https images, DB schema v2             |
| **3.1.0** | 2026-11-12 | Math and code highlighting fixed, per-document autosave, 375 kB entry bundle, server bundle no longer public, tests and CI |
| **3.0.0** | 2026-03-15 | GitHub-style theme, startup race fix, smaller Monaco bundle, hardening                                                     |
| **2.0.0** | 2025-11-02 | Local-first rewrite: IndexedDB, Monaco, split view, autosave, export                                                       |
| **1.0.0** | 2024-12-06 | First release: collaborative editing with Firebase                                                                         |

## Contributing

Contributions are welcome. See [CONTRIBUTING.md](CONTRIBUTING.md) for setup and conventions. Before you open a pull request, run:

```bash
npm run typecheck && npm run lint && npm test && npm run build
```

## License

[MIT](LICENSE) © 0xWulf

<div align="center">
  <p>
    <a href="https://github.com/hexawulf/MarkdownMate/issues/new">Report a bug</a> ·
    <a href="https://github.com/hexawulf/MarkdownMate/issues/new">Request a feature</a>
  </p>
</div>
