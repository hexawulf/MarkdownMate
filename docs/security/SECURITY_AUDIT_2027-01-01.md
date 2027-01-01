# Security Audit — MarkdownMate — 2027-01-01

## 1. Executive summary

- **Overall risk before this audit: MEDIUM. After the fixes on this branch: LOW.** Nothing lets a
  remote attacker run code or read someone else's data: there are no accounts, no server-side user
  data and no secrets. The real risks were content-triggered: a crafted document could freeze the
  tab on every load, a backup restore silently overwrote imported documents, and two tabs on one
  document could lose an edit. The static server had one request path that cost time with the
  square of its length.
- Findings: **35 confirmed, 0 downgraded, 0 rejected** by an independent verifier. No duplicates.

| Severity | Confirmed | Fixed here | Open |
|---|---|---|---|
| Critical | 0 | 0 | 0 |
| High | 1 | 1 | 0 |
| Medium | 3 | 3 | 0 |
| Low | 15 | 15 | 0 |
| Info | 16 | 1 (DEPS-003) | 15 (recorded, see §4 and §8) |

- Top 3 risks in plain language:
  1. A markdown file of about 100 KB with a crafted pattern froze the browser tab for tens of
     seconds, and because the document is reopened on every load, the app froze again after each
     reload (INJECTION-001).
  2. Restoring a backup with several documents while a document was open replaced every imported
     document but the last with the open document's text, and the app said the import worked
     (LOGIC-001).
  3. The self-host guide told people to install pm2 with root rights and no version pin, so any
     compromised release of pm2 or its dependencies would run as root on their server (DEPS-002).
- **Open findings:** none at Low or above. The 15 info items are best-practice notes without a
  direct exploit path. **Ready to release: yes**, once this branch's CI `check` is green.
- **Manual actions required** (GitHub settings, not code):
  - Add a tag-creation rule to the `protect-release-tags` ruleset so only maintainers can create
    `v*` tags, and consider a `release` environment for the release job (CICD-002, defence in
    depth on top of the new workflow gate).
  - Consider changing the `protect-main` bypass for admins from "always" to "pull requests only"
    (CICD-003).
  - No secret needs rotation: gitleaks found nothing in the tree, the full history or this
    branch, and GitHub secret scanning has 0 open alerts.

## 2. Scope & method

- Audited commit: `8c07db6` (`main`, v4.0.1), in a dedicated clone, not a deploy directory.
  Fix branch: `security/audit-2027-01-01`. Previous audit: `SECURITY_AUDIT_2026-11-30.md` on
  v3.5.2; its fixes were re-checked and hold, except where a finding below says otherwise.
- What users install: the web app only. Self-hosters install Node.js, the npm dependencies from
  the lockfile and, per `DEPLOYMENT.md`, pm2 or a systemd unit. All of it was reviewed; DEPS-002
  and INFRA-001 are the results. Nothing in the app runs as root.
- Method: a swarm of 5 read-only auditors covering all 14 layers in parallel (secrets,
  dependencies, CI/CD; injection; web; authn, authz, API, logging; crypto, logic, containers,
  infra, LLM), then one fresh verifier that re-checked every finding against the code, completed
  the variants and examined gaps. Layers with no attack surface: **authn** (no login, sessions or
  cookies; grep confirmed) and **llm** (no LLM features). **authz** still produced the full route
  matrix (§5). **containers**: no Dockerfile; runtime binding and env handling were reviewed.
  **infra**: the reverse-proxy config is not in the repo; documented snippets were reviewed.
- Reproduction: findings were reproduced against the production build on a loopback port, in
  Chromium (two-tab races, import, export from `file://`) and in Node (timings). Every fix has a
  regression test that fails on the old code.
- Tools: gitleaks 8.30.1 (full history, working tree, built bundle, branch diff), osv-scanner,
  `npm audit`, zizmor 1.33.1, actionlint 1.7.7, Playwright 1.66 / Chromium, Vitest. All scanners
  ran from their official container images.
- Limitations: behaviour behind the CDN and proxy (for example whether long runs of `/` reach the
  app) was not tested, because production is out of scope for the audit. Browser checks ran in
  Chromium only.

## 3. Architecture & trust boundaries

```mermaid
flowchart LR
  subgraph Browser["Browser (single user, all data local)"]
    MD["Markdown text<br/>(typed, pasted, imported)"] --> W["Render worker<br/>sanitize → KaTeX → Prism<br/>4 s budget"]
    W --> P["Preview<br/>(one innerHTML sink)"]
    ZIP[".md / .zip import<br/>50 MB, 5,000 docs"] --> S["Zustand store"]
    S <--> IDB[("IndexedDB<br/>markdownmate-db v2")]
    S <--> BC["BroadcastChannel<br/>(other tabs)"]
    S --> EXP["Export .md / .html / .zip"]
  end
  CDN["CDN + TLS"] --> RP["Reverse proxy"] --> EX["Express on 127.0.0.1<br/>static files + /api/health"]
  Browser -- "GET static assets" --> CDN
```

Untrusted input: the markdown the user opens (it can come from someone else), imported files,
messages from other same-origin tabs, and HTTP requests to the static server.

## 4. Findings

### [HIGH] DEPS-002 — Self-host guide installs pm2 as root, unpinned
- Location: `DEPLOYMENT.md` (PM2 option, steps 1 and 3). CWE-250, CWE-1357. Confidence: confirmed.
  Privileged code: yes (decides what runs as root on a self-hoster's server).
- Description: `sudo npm install -g pm2` ran pm2 and its whole dependency tree, install scripts
  included, as root, at whatever version was newest. `pm2 startup` then installed a root service
  without a word of caution.
- Scenario: a compromised pm2 release or dependency is published; everyone who follows the guide
  afterwards runs it as root. Rated by damage (root), not likelihood.
- Fix: the guide installs `pm2@7.1.4` into a user-level npm prefix with `--ignore-scripts`,
  recommends the systemd unit (`User=`) for start at boot and tells readers to review the `sudo`
  command `pm2 startup` prints. `tests/self-host-docs.test.ts` rejects root npm installs and
  unpinned pm2 installs in README and DEPLOYMENT.
- Status: **Fixed in `3b060e9`**.

### [MEDIUM] INJECTION-001 — Crafted markdown freezes the tab on every load
- Location: `client/src/modules/editor/PreviewPane.tsx`, `client/src/lib/markdownProcessor.ts`.
  CWE-400, CWE-1333. Confidence: confirmed.
- Description: the preview ran remark-parse, GFM, KaTeX and Prism on the main thread. Some inputs
  cost time with the square of their size: 100 KB of `*a` took about 50 s, 146 KB of `~~a` 36 s.
- Scenario: someone sends a user such a `.md` file. After the import the tab freezes. The document
  is now the most recently edited one, so every reload opens it and freezes again. Measured in
  Chromium: a 26.7 s main-thread stall.
- Fix: preview and HTML export render through `lib/renderMarkdown.ts`, which runs the pipeline in
  a dedicated worker (`lib/markdown.worker.ts`), one render at a time with the newest request
  winning, and terminates the worker after 4 s. The preview then says the document is too complex
  to preview; editing brings it back. Two pipeline packages have a DOM-only "browser" build, so
  the worker bundle uses their published "worker" entry (`vite.config.ts`).
- Tests: `renderMarkdown.test.ts` (queue, timeout, restart), `tests/e2e/preview-budget.spec.ts`
  (import the crafted file: stall under 1 s, also after a reload; fails on the old code).
- Status: **Fixed in `d96d7e4`**.

### [MEDIUM] INJECTION-002 — Quadratic trailing-slash regex in the SPA fallback
- Location: `server/static.ts` (`isClientRoute`). CWE-1333. Confidence: confirmed (the path
  through the CDN and proxy was not tested).
- Description: `/\/+$/` is retried at every slash. One 16 KB path of slashes held the event loop
  for ~160 ms; 40 such requests in flight pushed `/api/health` from 1 ms to 6.3 s for everyone.
- Fix: a linear loop with identical results. Regression test: 64,000 slashes under 100 ms
  (2.5 s before).
- Status: **Fixed in `0a92058`**.

### [MEDIUM] LOGIC-001 — Multi-document import overwrote imported documents
- Location: `client/src/stores/useDocumentsStore.ts` (`createDocument`), `client/src/pages/Editor.tsx`
  (import). CWE-362. Confidence: confirmed in Chromium and jsdom.
- Description: `createDocument()` switched the store's open document before the editor switched
  its text, so the autosave wrote the previous document's text into each new document when the
  next one was created. Only the last imported document kept its content; "New document" had the
  same window.
- Fix: creating a document no longer opens it; callers open it through the editor's select path,
  which switches document and text together. Imports now go through one `importDocuments()`
  transaction (see INJECTION-005).
- Test: `Editor.import.test.tsx` (three files imported while a document is open; each keeps its
  content, the open one is unchanged).
- Status: **Fixed in `312ba76`**.

### [LOW] AUTHZ-001 — Dev server `fs.deny` dropped Vite's default deny list
- `vite.config.ts`. CWE-552. Setting `deny` replaces Vite's defaults, so key and certificate
  files, `.npmrc` and `.git/` contents were readable through `/@fs/` on a reachable dev server; the
  config also set `host: "0.0.0.0"`. Fix: the defaults are repeated before the dotfile rule and the
  host line is gone; checked on a live dev server (`/@fs/<repo>/.git/config` → 403).
  `tests/vite-config.test.ts`. Production never runs Vite. **Fixed in `7967334`**.

### [LOW] CICD-001 — Release job restored the npm cache
- `.github/workflows/release.yml`. CWE-349. The tag-triggered job that publishes restored a
  dependency cache written by an earlier run on `main`, and its ad-hoc `npm install -g` step reads
  from it. Fix: `package-manager-cache: false`; zizmor's cache-poisoning finding is gone.
  **Fixed in `79ab062`**.

### [LOW] CICD-002 — Any `v*` tag was released
- `.github/workflows/release.yml`. CWE-284. A tag on a side branch, or on a commit whose CI failed,
  was built, attested and published. Fix: the first step requires the tagged commit to be on
  `main` and its `check` run to have succeeded (waits up to 25 minutes), before `npm ci`. Tag
  creation rules are a manual action (§1). **Fixed in `d05b4db`**.

### [LOW] CICD-004 — SECURITY.md named an old release line and a personal contact
- `SECURITY.md`. CWE-1059. Fix: the table names 4.x, the contact is the project address, and
  `tests/security-policy.test.ts` ties the supported row to `package.json`. **Fixed in `4479080`**.

### [LOW] CONTAINERS-001 — `.env.example` switched a copied `.env` into dev mode
- `.env.example`, `README.md`. CWE-1188. With a `.env` copied from the example,
  `node dist/index.js` ran the Vite dev server (transformed source, absolute paths, dev CSP hash).
  Fix: the example sets `NODE_ENV=production` and documents `HOST`; a docs test pins it.
  **Fixed in `5697723`**.

### [LOW] DEPS-001 — The DOMPurify override never reached the bundle
- `vite.config.ts`, `package.json`. CWE-1104, CWE-1395. Monaco 0.58 imports its own vendored
  DOMPurify 3.4.17; the 3.5.1 override changed the lockfile only, and the 4.0.1 notes said the
  high advisory was fixed. Not exploitable here (both advisories need `SAFE_FOR_TEMPLATES`, which
  Monaco never sets). Fix: Monaco's import resolves to the patched package, and
  `scripts/check-bundled-dompurify.mjs` (run in CI and before packaging a release) fails if any
  other copy ships. The 4.0.1 changelog entry carries a correction. **Fixed in `2873820`**.

### [LOW] INJECTION-003 — Import size cap could be bypassed
- `client/src/lib/backup.ts`. CWE-409, CWE-770. `manifest.json` was inflated without a cap (a
  597 KB zip took 751 MB), the 50 MB cap applied per file, and an entry that under-declared its size
  was inflated in full. Fix: one byte budget per import across all files, enforced while
  streaming; 5 MB cap for the manifest. A 200 MB manifest in a 204 KB zip is now rejected in 3 ms.
  **Fixed in `8773e48`**.

### [LOW] INJECTION-004 — Unbounded titles and a quadratic file-name trim
- `client/src/lib/export.ts`, `useDocumentsStore.ts`. CWE-1333, CWE-770. 80,000 `.-` pairs in a
  title took 20 s to turn into a file name; multi-MB titles hung "Export all". Fix: linear trim on
  the first 4,096 characters; titles capped at 200 characters on create, rename and import.
  **Fixed in `c63a3fd`**.

### [LOW] INJECTION-005 — No limit on documents per import
- `backup.ts`, `Editor.tsx`, store. CWE-770. A 67 KB zip could create a million documents, each
  in its own transaction. Fix: 5,000 documents per import, counted before reading; one
  `importDocuments()` transaction and list update; the toast names the limit. **Fixed in `9a505a9`**.

### [LOW] INJECTION-006 — Backups with an empty document could not be restored
- `backup.ts`. CWE-703. JSZip keeps no size record for an entry declared empty, and the size
  check read that as "too large". Fix: such entries count as 0 bytes (a declared-empty entry cannot
  carry data; tested with a patched archive). **Fixed in `2b8edb2`**.

### [LOW] LOGGING-001 — Client aborts logged as 500s in an unbounded log
- `server/static.ts`, `server/src/logger/index.ts`. CWE-779, CWE-400. Fix: aborted sends are not
  passed to the error handler; the log keeps at most 5 files of 10 MB. **Fixed in `517e417`**.

### [LOW] LOGIC-002, LOGIC-003, LOGIC-004 — Cross-tab and failed-write edit loss (one root cause)
- `client/src/lib/autosave.ts`, `hooks/useAutosave.ts`, store, `Editor.tsx`. CWE-362, CWE-367.
  - LOGIC-002: "Changed in another tab" did not stop the write already scheduled, so the other
    tab's edit was overwritten anyway.
  - LOGIC-003: a document trashed in another tab stayed open and was edited silently; after
    Empty trash every save failed forever.
  - LOGIC-004: a write that failed during a document switch dropped the edit.
- Fix: the autosaver can hold (nothing written, edits kept), discard, and retry failed edits per
  document; writes run in order. Each write of the open document is a compare-and-set on the
  `updatedAt` the tab last saw, checked in the same transaction, so a racing write raises the
  banner instead of overwriting. A removed open document gets its own banner (Restore, Save as new
  document, Close), and a write to a gone document is not retried.
- Tests: controller unit tests (5 fail on the old code) and `tests/e2e/cross-tab.spec.ts` (two real
  tabs; both fail on the old code, pass 3/3 repeated). **Fixed in `1c7821a`**.

### [LOW] WEB-001 — Exported HTML had no CSP
- `client/src/lib/export.ts`. CWE-693. Fix: a meta CSP (`default-src 'none'`, inline styles plus
  the pinned KaTeX stylesheet and fonts, images over https or data:, `base-uri`/`form-action`
  'none') and `no-referrer`. Checked from `file://` in Chromium: zero violations, styles apply.
  **Fixed in `fd79343`**.

### [INFO] Fixed as cheap prevention
- **DEPS-003** — dev-only minimatch advisories (2 moderate): same lockfile change as Dependabot
  PR #108. `npm audit` now reports 0. **Fixed in `f801ead`**.

### [INFO] Recorded, no code change in this PR
| ID | Note |
|---|---|
| API-001 | No application rate limit. Acceptable for a static server behind a CDN and proxy; add one with any expensive endpoint. |
| API-002 | Non-GET/HEAD methods outside `/api` get Express's default escaped 404 page. |
| CICD-003 | `protect-main` lets admins bypass every rule; 0 approvals required (GitHub setting). |
| CICD-005 | The release job's build steps share the job that holds the OIDC and write tokens; splitting build and publish jobs would narrow it. |
| CRYPTO-001 | Exported HTML loads KaTeX fonts from the CDN without SRI (fonts cannot carry SRI from CSS). |
| CRYPTO-002 | Documents are stored unencrypted in IndexedDB (local-first by design). |
| DEPS-004 | Dependabot has no cooldown for newly published versions. |
| DEPS-005 | The documented deploy builds from `git pull`; the attested release tarball is not verified on deploy. |
| INFRA-001 | The sample systemd unit has no sandboxing directives. |
| LOGGING-002 | The `/api` console line logs the raw URL (no injection possible; Node rejects control bytes). |
| LOGGING-003 | The log file is created with default (0644) permissions; it holds no secrets. |
| SECRETS-001 | Old commits still contain internal host names and paths; the tree is clean, history is not rewritten. |
| WEB-002 | A CSP comment says http images stay blocked; helmet's `upgrade-insecure-requests` upgrades them. |
| WEB-003 | No `Permissions-Policy`; `X-Frame-Options: SAMEORIGIN` is weaker than `frame-ancestors 'none'` (which wins in modern browsers). |
| WEB-004 | KaTeX runs with default `maxSize`/`strict`; output stays clipped inside the preview. |

## 5. Route / endpoint access matrix

Every route is public; there is nothing to authorize. Production server:

| Method | Path | Auth | Notes |
|---|---|---|---|
| GET, HEAD | `/`, `/editor` (trailing slashes stripped) | none | app shell, `no-cache` |
| GET, HEAD | other paths | none | app shell with 404 |
| GET, HEAD | `/assets/<hashed>` | none | immutable, 1 year; missing file → text 404 |
| GET, HEAD | public files (`robots.txt`, `sitemap.xml`, `llms.txt`, icons) | none | 1 hour |
| GET | `/api/health` | none | `{status, timestamp, service}`, `no-store` |
| any | other `/api/*` | none | JSON 404 |
| other methods | outside `/api` | none | default escaped 404 (API-002) |

Path traversal, malformed `%` sequences, `//` prefixes and oversized headers were probed: all stay
inside the public directory or get 400/404/431. The dev server (`npm run dev`) adds Vite's
middleware with host checking on and, after AUTHZ-001, Vite's full deny list.

## 6. Dependency summary

| Package | Before | After | Note |
|---|---|---|---|
| minimatch (dev) | 11.0.10 | 11.0.31 | 2 moderate advisories (DEPS-003) |
| @isaacs/nonrecursive-glob-match (dev) | 1.1.0 | 1.1.14 | same |
| brace-expansion (dev) | 5.1.2 | 5.1.6 | same |
| DOMPurify inside Monaco | 3.4.17 (vendored) | 3.5.1 (package) | DEPS-001 |

`npm audit`: 2 moderate → 0. No major upgrades.

## 7. Positive observations

- The sanitize → KaTeX → Prism order holds: 22 XSS payload families (raw HTML, `javascript:`
  variants, KaTeX `\href`/`\url`/`\html*`/`\includegraphics`, Prism tricks, id clobbering) were all
  dropped or escaped. KaTeX `trust` stays off.
- The production CSP is strict (`script-src 'self'`) and pinned by e2e header tests; the dev-only
  hash fails closed.
- The server binds loopback by default, hides 5xx messages and never reads `X-Forwarded-*`.
- Releases are tag-driven with SBOM, SHA256SUMS and attestation; all Actions are SHA-pinned with
  `persist-credentials: false` and least-privilege permissions.
- The 2026-11-30 fixes (manifest shape validation, linear word count, SRI on the KaTeX
  stylesheet, upgrade-safe IndexedDB schema) all hold.

## 8. Recommendations beyond this PR

- Split the release workflow into a build job without write tokens and a publish job (CICD-005).
- Add a Dependabot cooldown (DEPS-004) and document deploying the attested tarball or a verified
  signed tag (DEPS-005).
- Add sandboxing directives to the sample systemd unit (INFRA-001).
- Add `Permissions-Policy` and `X-Frame-Options: DENY` (WEB-003); correct the http-image comment
  (WEB-002).
- Follow upstream micromark for a fix to the quadratic emphasis and strikethrough resolvers; the
  worker budget contains them but a fix would let such documents preview.

## 9. Out-of-scope observations

- GFM footnotes get the `user-content-` prefix twice, so footnote links in the preview do not
  jump. Not a security issue; fixed separately in this release.

## Appendix A — Rejected findings

None. The verifier confirmed all 35 findings and found no new ones in its gap check (XSS payloads,
localStorage inputs, search, `window.open`, build output, dev scripts).

## Appendix B — Raw tool output summary

| Tool | Result |
|---|---|
| gitleaks 8.30.1 | 0 leaks: full history (208 commits), working tree, built bundle, this branch's diff |
| GitHub secret scanning | 0 open alerts; 0 triage or draft advisories at start and end |
| npm audit | 2 moderate (dev only) → 0 |
| osv-scanner | same two dev-only advisories as npm audit |
| zizmor 1.33.1 | cache-poisoning (release.yml) → fixed; remaining: 1 informational note on the pinned `npm install -g npm@…` step |
| actionlint 1.7.7 | 1 SC2016 info (intentional single-quoted `node -e`) |
