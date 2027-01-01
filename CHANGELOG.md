# Changelog

All notable changes to MarkdownMate will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.0.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

## [5.0.0] - 2027-01-01

No change to stored documents: the IndexedDB schema stays at version 2, so 4.x and 5.0 can be used on the same data.

### Added
- **Tags:** add tags to a document from its menu (**Edit tags**), see them as chips in the list, and filter the list by a tag. Search matches tags too. Tags survive **Export all** and **Import**.
- **Command palette:** `Ctrl/Cmd + K` or the ⌘ button finds a document by typing part of its title or tags, and runs commands: new, duplicate, rename, export, print, import, theme, view, settings, shortcuts, About.
- **Settings dialog** with line numbers and minimap toggles; every setting is remembered in this browser.
- Status bar: the word count of the selected text, the reading time, and a save-state button that saves at once.
- The document list shows a one-line text preview under each title.

### Changed
- On phones the header is one row; the Editor/Split/Preview switch is in the status bar.
- The Export menu is grouped into *This document* and *All documents*, with shortcut hints.
- The preview and HTML export render in a background worker with a 4-second budget, so a document that is very slow to render shows a notice instead of freezing the tab.

### Fixed
- Importing several documents while one was open replaced the content of all but the last with the open document's text.
- "Changed in another tab" now really stops this tab from writing until you choose; an edit that races the other tab raises the banner instead of overwriting it.
- A document moved to the trash or deleted in another tab is no longer edited silently; a banner offers Restore, Save as new document or Close.
- A save that fails while you switch documents is kept and retried.
- Backups that contain an empty document can be restored again.
- Footnote links in the preview and in exported HTML jump to their notes again.
- Long lines in the document list truncate instead of widening it; the toast close button has an accessible name.

### Security
- Full security audit of 4.0.1 (14 layers, independent verification, report in `docs/security/SECURITY_AUDIT_2027-01-01.md`): 1 high, 3 medium and 15 low findings, all fixed; info items are recorded.
- Imports are bounded: one 50 MB budget per import, enforced while unzipping, a 5 MB cap for `manifest.json`, at most 5,000 documents, and titles of at most 200 characters.
- The static server strips trailing slashes in linear time; client aborts are no longer logged as errors, and the log file rotates.
- Exported HTML carries its own Content-Security-Policy and sends no referrer.
- Monaco now uses the patched DOMPurify package instead of its vendored 3.4.17; a build check fails if another copy ships.
- The release workflow publishes only a tag on `main` whose CI passed, and restores no dependency cache.
- The self-host guide installs pm2 as a normal user, pinned; `.env.example` keeps the server in production mode; the dev server keeps Vite's default file deny list.
- `npm audit`: 0 vulnerabilities.

## [4.0.1] - 2026-12-26

No change to stored documents: the IndexedDB schema stays at version 2.

### Fixed
- Importing a zip that has no `manifest.json` at its top level, for example one made by macOS Finder, no longer adds a junk `._name` document for each file. Entries under `__MACOSX/` are skipped (#106).
- An exported file name that is cut at 120 characters no longer ends in a dot, space or hyphen (#103).

### Added
- `/llms.txt`, a static intro for crawlers and slow loads, and structured data for search engines.

### Changed
- `helmet` 9 (the response headers are the same), TypeScript 6, ESLint 10, and routine updates of Radix UI, Zustand, Vite and the test tools.
- Removed unused code: a store flag and a character count.

### Security
- Raise the `monaco-editor` → `dompurify` override from 3.4.18 to 3.5.1 (GHSA-hrxw-jjj6-2g2j, high). This turns the CI `npm audit --audit-level=high` gate green again.
- *Correction (2027-01-01 audit, DEPS-001):* the override changed the lockfile but not the bundle. Monaco 0.58 imports its own vendored DOMPurify 3.4.17, which is what 4.0.1 shipped. It was not exploitable (both advisories need `SAFE_FOR_TEMPLATES`, which Monaco never sets). 5.0.0 ships the patched package and checks the bundle.

## [4.0.0] - 2026-11-30

### Added
- **Attested releases:** pushing a `v*` tag now builds the release automatically — dist tarball (asserted to contain no `.env*` files), CycloneDX SBOM and SHA256SUMS, signed with build attestations, notes taken from this changelog.
- **IndexedDB upgrade-safety check** (`npm run test:idb-upgrade`): drives the previous release and the new build in the same persistent browser profile and proves the database stays at version 2 with every document intact. Run it during release verification.
- **Accessibility & CSP e2e suite:** a full editing session with zero `securitypolicyviolation` events and zero console errors, axe scans for WCAG 2 A/AA in both themes, and a 390 px no-horizontal-scroll check.
- **Autosave failure toasts:** a failed write (storage full or blocked) now tells the user instead of only logging to the console; the edit stays pending and is retried.

### Changed
- React 18 → 19, Express 4 → 5, Tailwind CSS 3 → 4 (via `@tailwindcss/postcss`, typography and animate plugins preserved, v4 utility renames applied), tailwind-merge 3, jest-dom 8 with vitest 5, dotenv 18, and the CI matrix on Node 24 to match production.
- The server binds `127.0.0.1` by default (set `HOST` to serve on other interfaces), an unset `NODE_ENV` now fails safe to production, and graceful shutdown can no longer be stalled by a keep-alive connection.
- The default log file is `<user's home>/logs/markdownmate.log` instead of a hard-coded path; `LOG_FILE` still overrides it.
- Unknown `/api/*` routes answer with the app's JSON error shape instead of an Express HTML page.
- Light theme: primary buttons use dark ink text (5.05:1) instead of white (3.74:1 — a WCAG AA failure the dark theme had already fixed).

### Security
- Full security audit (nine layers with independent verification, report in `docs/security/SECURITY_AUDIT_2026-11-30.md`); every medium and low finding is fixed (info items are recorded in the report): crafted-import and crafted-markdown freezes (quadratic regexes, unvalidated zip manifests, unbounded import sizes), raw `err.message` on 5xx, missing SRI on the exported HTML's CDN stylesheet, a cross-tab autosave race, `.gitignore` coverage for Vite's non-local env files, a full-dependency audit gate in CI, and CSP-directive pinning in the e2e header test.

## [3.5.2] - 2026-11-29

### Fixed
- Deleting the open document while it had an unsaved edit no longer brings it back: the autosave flush after the delete saved the edit to the trashed copy and also put that copy back at the top of the active document list. The edit is still kept on the trashed copy, so restoring it keeps the last change (#78).

## [3.5.1] - 2026-11-23

### Added
- Teal `MM` favicons (`favicon.svg`, `favicon.ico`, `favicon-16x16.png`, `favicon-32x32.png`, `apple-touch-icon.png`) tracked in `client/public/` and unified teal accent highlights (`#14B8A6` / `#0D9488`) across CSS tokens, Monaco themes, and HTML export (`055f4fb`, `5e8fbf3`).

### Fixed
- **Dark-mode contrast:** fixed inverted active-tab text contrast on the view-mode switcher (`--secondary-foreground`) and improved dark primary button contrast (`--primary-foreground`), plus teal accent styling on the font-size slider.
- **Desktop & mobile layout:** merged the `[Editor | Split | Preview]` toggle into the top header on desktop (reclaiming ~52 px vertically), stopped `"MarkdownMate"` from truncating on 390 px phones, collapsed the mobile status bar to a single line, defaulted `< 768 px` to Editor view while keeping Split selectable, added responsive preview padding and mobile modal margins, and made sidebar row action buttons visible on touch screens.
- **Print to PDF:** hid app chrome (header, sidebar, status bar, Monaco pane) when printing, reset print container overflow/height, and added ink-friendly light code-block print styles.
- **Preview & UX polish:** removed stray bullets next to GFM task-list checkboxes, replaced leftover sepia prose pre tokens, replaced 404 dev boilerplate with user copy and a `"Back to editor"` link, synced the About modal (`What's new in 3.5` and shortcuts list), guarded `ThemeProvider` `localStorage` access, and added error/success toasts for export and import.

### Removed
- Removed unrelated leftover stylesheets (`styles.css`, `theme.css`), unused `resizable.tsx` UI primitive, dead v1 collaboration CSS rules, and 5 broken legacy measurement scripts under `scripts/`.

### Documentation
- Aligned `DEPLOYMENT.md` (Node 22+, `dist/public`, direct `dist/index.js` pm2 config, removed duplicate nginx security/cache headers per MM-09), `README.md` (Vite 8), `SECURITY.md` (`3.5.x`), `CONTRIBUTING.md`, `client/AGENTS.md`, and `server/AGENTS.md` with the current app.

## [3.5.0] - 2026-11-22

### Changed
- Build on **Vite 8** (Rolldown) with `@vitejs/plugin-react` 6.3, esbuild 0.28 and tsx 4.23 (#68).
- **Monaco 0.57**: 0.56 added an `exports` map (`./*` → `./esm/vs/*.js`), so the editor worker is now imported as `monaco-editor/editor/editor.worker?worker`; the old deep path left the app on "Loading…" (#70).
- Dependency updates: helmet 8.3, winston 3.19, radix-ui, wouter 3.13, zustand 5.1, idb 8.0.4, date-fns 4, lucide-react 1.x, Playwright 1.65.1 and others (#63, #65, #66, #70).

### Security
- DOMPurify bundled by Monaco overridden 3.4.15 → **3.4.18** (five low-severity advisories; Monaco ships in the client) (#71). `npm audit`: 0.

## [3.4.0] - 2026-11-19

### Added
- Sync scroll between the editor and the preview in Split view, in both
  directions (based on PR #51 by @AdelinoGP). The preview stamps
  `data-source-line` anchors on its top-level blocks, so the two panes track by
  source line rather than a plain scroll ratio, which stays accurate when blocks
  have different heights (images, tables, math, long code). A "Sync Scroll"
  toggle in Settings turns it on or off; it is on by default and remembered per
  browser. The exported HTML never contains the anchors.

### Fixed
- Windows path resolution in `vite.config.ts` (from PR #51): use `fileURLToPath`
  instead of `new URL(import.meta.url).pathname`, which produced `/D:/…` paths
  on Windows and broke the build and dev server. Linux and macOS are unchanged;
  `outDir` stays `dist/public`.
- Development-mode CSP (from PR #51): `script-src 'self'` blocked the inline
  react-refresh preamble `@vitejs/plugin-react` injects, so the app did not load
  under `npm run dev`. The preamble is now allowed by its sha256 hash, only when
  `NODE_ENV` is exactly `development`. Production (and any unset or other value)
  keeps the strict `script-src 'self'`.

## [3.3.1] - 2026-11-19

### Fixed
- Phone layout (MM-12): below 768 px the document list is a slide-over panel
  opened from a new "Documents" button in the header (Escape or a tap outside
  closes it), and the Settings/Export buttons show icons only. The page no
  longer scrolls sideways at 390 px.
- Security headers (MM-09): the nginx vhost no longer adds its own
  X-Frame-Options, X-Content-Type-Options and X-XSS-Protection on top of the
  app's, so each is sent once, and X-XSS-Protection is the app's `0` instead of
  two conflicting values. The e2e header test now checks all three.

### Security
- `@tailwindcss/typography` pins `postcss-selector-parser` 6.0.10
  (GHSA-rj75-hqrm-r3gf, moderate, build time only). An npm override lifts it to
  6.1.6, which Tailwind already uses. The generated `prose` CSS is unchanged.
  `npm audit` now reports 0 findings, including dev dependencies.

## [3.3.0] - 2026-11-19

### Added
- A Playwright browser smoke test (headless Chromium) that drives the
  production build and covers rendering under the real CSP, the KaTeX + Prism
  output, IndexedDB persistence, the trash, the zip backup round-trip, two-tab
  sync and the v3.2.0 stuck-upgrade regression. It runs in CI after the build,
  and a read-only `@live` subset can run against the deployed site.

### Changed
- Upgraded KaTeX from 0.16.47 to 0.19.1, clearing the last four low-severity
  production `npm audit` findings (GHSA-238p-pmpm-9mq7). Math rendering, the
  `trust`-off default and the CSS/font loading are unchanged.
- A document created, renamed or deleted in another tab now appears in this
  tab's sidebar without a reload. A tab ignores its own broadcasts, so it does
  not rescan the database after each local autosave.
- The e2e server rebuilds before a local run and stops on a failed build, so the
  suite never runs against a stale `dist/`. CI uses its own build step.

### Fixed
- A flaky Editor unit test (about 1 run in 4 when run with its siblings) that
  read a document list a previous test could still rewrite.

## [3.2.1] - 2026-11-18

### Fixed
- The app no longer hangs on "Loading…" when a tab with an older version
  (3.1.0) is still open during the database upgrade to schema v2. The
  browser holds the upgrade until the old tab closes; the app now says so
  ("Close every other MarkdownMate tab or window") and continues by itself.
- A 3.2.x tab now releases its database connection and reloads when a newer
  version in another tab needs to upgrade, so future upgrades cannot get stuck.

## [3.2.0] - 2026-11-18

Audit 2026-11-18 (findings MM-01…MM-11).

### Fixed
- Deleting the only document no longer leaves the page stuck on "Loading…"; the
  app auto-creates a document or shows a "New document" empty state (MM-01).
- Re-selecting the already-open document is a no-op, so a pending edit is kept (MM-07).
- Writes use a single IndexedDB transaction and a `BroadcastChannel`, so two tabs
  stay in sync; a tab with unsaved edits sees a "Changed in another tab" banner (MM-02).
- Remote images render in the preview: `img-src` allows `https:` (http still blocked) (MM-03).
- Duplicate flushes the pending edit first; delete/duplicate/rename show a toast on
  failure; an edited document moves to the top of the list (MM-08).
- The editor keeps a single Monaco instance across Editor/Split/Preview, so undo
  history survives view switches (MM-06).
- The render-error colour uses a real theme token instead of an undefined one (MM-11).

### Added
- Persistent-storage request (`navigator.storage.persist()`), "Export all" (a
  `.zip` of `.md` files + `manifest.json`) and "Import"; the About dialog shows
  the persistence state (MM-04).
- A working Trash: IndexedDB schema version 2 (drops the invalid `by-isDeleted`
  index, keeps every record), restore, delete forever, empty trash, and a 30-day
  auto-purge (MM-05).
- `fake-indexeddb` + React Testing Library test harness.

### Changed
- `tailwindcss-animate` moved to devDependencies; production audit 14 → 4 (MM-10).
- pm2 runs `dist/index.js` directly; the log path comes from `LOG_FILE` (MM-09).
- `AGENTS.md` (root, client, server) rewritten for the real app; stale planning
  docs moved to `docs/archive/`; the screenshot script fixed as `.cjs` (MM-11).

## [3.1.0] - 2026-11-12

### Refactoring audit: fixes, smaller bundle, tests and CI

### 🐛 Fixed
- **Math and code highlighting**: `rehype-sanitize` ran after KaTeX and Prism and stripped their output; it now runs before them
- **Autosave**: tracked per document. Opening a document no longer re-saves it, and switching documents inside the debounce window no longer drops the pending edit. Pending edits are flushed on tab hide and unmount
- **Keyboard shortcuts**: removed four shortcuts (Ctrl+B / I / K / Shift+P) that only swallowed the key press
- **Export**: file names are sanitized; HTML export links the KaTeX CSS of the installed version and includes token colours
- **Server**: `PORT` is honoured (default 5004); unknown paths return 404 instead of 200

### ⚡ Performance
- Entry chunk 4,779 kB → 375 kB (1,336 kB → 121 kB gzip); Monaco and the markdown pipeline load as separate chunks
- Preview rendering is debounced (150 ms)
- Hashed assets are served with `max-age=31536000, immutable`

### 🔒 Security
- The client builds into `dist/public` and only that directory is served; the server bundle and source maps are no longer downloadable
- `npm audit fix` without majors, Express 4.22.3: 20 findings (1 critical, 7 high) → 6 (none critical or high)

### 🔧 Changed
- Vite is imported only in development; dead code removed
- Added Vitest (44 tests), ESLint and a CI workflow
- `npm run build` removes `dist/` first

---

## [3.0.0] - 2026-03-15

### Visual & UX Overhaul

This release introduces a refined visual identity, startup stability improvements, and codebase hardening.

### ✨ Added
- **GitHub-Minimal Theme**: Complete visual overhaul with a clean, GitHub-inspired design language
- **Monaco Bundle Optimization**: Removed unused Monaco workers, reducing bundle size

### 🐛 Fixed
- **Startup Race Condition**: Fixed a bug where a spurious "Untitled Document" was created on every app load due to a race between IndexedDB loading and the auto-create logic. The editor now waits for the initial document load to complete before deciding whether to create a default document.

### 🔧 Changed
- **Codebase Hardening**: Removed dead code, fixed minor bugs, cleaned up dependencies
- **Version**: Bumped to 3.0.0 across package.json, About modal, and documentation

---

## [2.0.0] - 2025-11-02

### 🎉 Major Refactoring: Local-First Architecture

This release represents a complete architectural shift from a collaborative, server-dependent application to a fast, local-first markdown editor.

### ✨ Added
- **IndexedDB Storage**: All documents now stored locally in browser (via idb)
- **Local-First Architecture**: Zero server dependencies for document management
- **Split View**: Editor | Preview | Split modes with draggable resizer
- **Autosave**: Automatic saving with 500ms debounce
- **Status Bar**: Real-time word/character count, cursor position, last saved time
- **Export Options**: 
  - Export to Markdown (.md)
  - Export to self-contained HTML with inlined styles
  - Print to PDF with optimized print stylesheet
- **Keyboard Shortcuts**: Full keyboard navigation (Cmd/Ctrl+S, E, /, etc.)
- **Settings Panel**: Font size slider, word wrap toggle
- **Document Management**: Create, rename, duplicate, soft-delete with restore
- **Search**: Filter documents by title, content, or tags
- **Markdown Pipeline**: Enhanced processing with remark-gfm, rehype-katex, rehype-sanitize
- **Security Headers**: helmet.js integration with CSP

### 🔒 Security Improvements
- HTML sanitization with rehype-sanitize (XSS protection)
- Content Security Policy headers
- No eval() or dynamic code execution
- Image handling via data URLs (no external requests)
- helmet.js security headers

### 🗑️ Removed
- **Firebase Authentication**: Removed all auth dependencies
- **Firebase Admin SDK**: Server-side auth removed
- **PostgreSQL Database**: Removed Drizzle ORM and all DB code
- **WebSocket/Collaboration**: Removed real-time editing features
- **Multi-user features**: Teams, workspaces, document sharing
- **GitHub Pages deployment**: Now self-hosted only
- **Session management**: express-session, connect-pg-simple
- **Removed dependencies**: 
  - firebase, firebase-admin
  - drizzle-orm, drizzle-kit, @neondatabase/serverless, pg
  - ws (WebSocket)
  - passport, passport-local, openid-client
  - connect-pg-simple, express-session, memorystore
  - cors (no longer needed)
  - mammoth, turndown, @octokit/rest (old import/export)
  - Various unused Radix UI components

### 🔄 Changed
- **Server**: Minimal Express server for static file serving + /api/health endpoint
- **Port**: Standardized on PORT=5004
- **Build**: Simplified build process, removed gh-pages scripts
- **Documentation**: Complete rewrite for single-user, local-first usage
- **Package size**: Reduced from 538 to 536 packages

### 📝 Documentation
- New README with local-first focus
- Raspberry Pi deployment guide with Nginx configuration
- Keyboard shortcuts reference
- Privacy & security documentation
- Roadmap for future features

---

## [1.0.0] - 2024-12-06

### Added
- Initial release of MarkdownMate
- Core collaborative editing functionality
- Real-time document synchronization
- Professional startup landing page
- GitHub Pages deployment configuration
- Comprehensive documentation

### Features
- **Editor**: Monaco editor with syntax highlighting
- **Collaboration**: Real-time editing with live cursors (deprecated in 2.0)
- **Markdown**: Full GitHub Flavored Markdown support
- **UI**: Modern, responsive design with dark/light themes
- **Performance**: Optimized bundle with code splitting
- **Deployment**: Automated GitHub Pages deployment (deprecated in 2.0)
