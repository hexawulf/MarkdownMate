# Security Audit — MarkdownMate — 2026-11-30

## 1. Executive summary

- **Overall risk: LOW.** The core attack surface — the markdown → HTML pipeline, the strict CSP,
  the static server — held up under a 9-layer swarm audit with independent verification. The two
  medium findings are both client-side denial-of-service paths that require the user to import or
  paste attacker-influenced content; there is no auth, no server-side user data and no secret
  anywhere in the system.
- Findings: **29 after deduplication (38 raw), 26 confirmed, 3 downgraded, 0 rejected.**
- Confirmed by severity (after the three downgrades): **2 medium, 13 low, 14 info**.
  Fixed here: every medium and low finding (15) plus one info finding as cheap prevention
  (API-006) — 16 findings in 15 fix commits; the remaining 13 info findings are recorded in
  §4/§8/§9 without code changes.

| Severity (final) | Confirmed | Fixed here | Deferred |
|---|---|---|---|
| Critical | 0 | 0 | 0 |
| High | 0 | 0 | 0 |
| Medium | 2 | 2 | 0 |
| Low | 13 | 13 | 0 |
| Info | 14 | 1 (API-006, cheap prevention) | 13 (see §4/§8/§9) |

- Top 3 risks in plain language:
  1. A crafted "backup" .zip with a non-string manifest title is stored unvalidated and crashes the
     whole app on every load (no error boundary) — a persistent white screen (CRYPTO-001).
  2. Quadratic regexes in the word counter let a crafted document freeze the tab, and the frozen
     document autosaves, so it refreezes on every reopen (INJECTION-001).
  3. A collection of hardening gaps: raw `err.message` on 500s, all-interfaces listen, dev-mode
     fallback when `NODE_ENV` is unset, no SRI on the CDN stylesheet in exported HTML, and a CI
     audit gate that skips the packages that actually ship to browsers.
- **Manual actions required: none.** No secrets were found anywhere (tree, full git history, GitHub
  secret-scanning API: 0 alerts). Nothing needs rotation.

## 2. Scope & method

- Audited commit: `90a5938` (main, v3.5.2), in a fresh dedicated clone. Branch: `security/audit-2026-11-30`.
- Method: 9 parallel read-only layer auditors (secrets, dependencies, injection, web/client-side,
  API+logging, crypto+logic, containers+runtime, CI/CD, client logging/privacy), followed by a
  fresh independent verifier that deduplicated (7 merge groups), re-verified every claim against the
  code, corrected three claims, and examined 9 gap areas (0 new findings).
- Layers skipped, with reason: **authentication** and **authorization** — the app has no login,
  sessions, cookies, JWT, OAuth or per-user server data (single-user, local-first); the full route
  matrix below covers every route. **LLM/agent** — no LLM features exist.
- Deployment context used for severity: a public site behind a TLS reverse proxy on the same host;
  no auth, no server DB; all documents live in the browser's IndexedDB.
- Tools: `npm audit` (0 vulns, full and `--omit=dev`), `trivy fs` via the official Docker image
  (0 vulns), pattern-based git-history scan (no gitleaks/trufflehog/semgrep/osv-scanner/actionlint
  available on the audit host), GitHub secret-scanning + ruleset APIs (read-only), and manual code
  review of every layer.
- Limitations: static analysis only (no adversarial payloads were executed against the live
  pipeline); the browser-based flows (zip import, autosave races) were verified by code tracing plus
  shipped unit/e2e tests, not by live exploitation. Per-rule settings of the branch-protection
  ruleset are not visible to non-admin API callers.

## 3. Architecture & trust boundaries

```mermaid
flowchart LR
  subgraph Browser["Browser (single user, all data local)"]
    M[Markdown source / imported .md / .zip] --> P[remark+rehype pipeline\nallowDangerousHtml:false\n+ rehype-sanitize] --> V[Preview dangerouslySetInnerHTML]
    M --> IDB[(IndexedDB markdownmate-db v2)]
    B[BroadcastChannel cross-tab]
  end
  subgraph Server["Express (same host)"]
    H[GET /api/health] --- S[static file serving\n+ helmet CSP]
  end
  U[User] --> Browser
  Browser -. HTTPS via reverse proxy .-> Server
```

Trust boundaries: (1) the only untrusted input is the user's own markdown and any files they import;
(2) the static server answers the public internet through the reverse proxy. There are no other
principals, no privileged actions, and no secrets.

## 4. Findings

### [MEDIUM] INJECTION-001 — Quadratic regexes in extractPlainText (client-side ReDoS)
- Location: `client/src/lib/markdown.ts:34-53`, sink `client/src/modules/editor/StatusBar.tsx:21`
- CWE-1333 / A04:2021, confirmed
- `extractPlainText` runs `![.*?](.*?)`-style regexes over the whole document on every content
  change; ~100 KB of repeated `![` (or `<`) freezes the main thread, and the autosaved document
  re-triggers the freeze on every load.
- Fix: single linear pass over the document (no nested wildcards), plus a regression test with the
  adversarial payload.
- Status: fixed in b5e004c.

### [MEDIUM] CRYPTO-001 — Crafted backup .zip manifest stored unvalidated → persistent app crash
- Location: `client/src/lib/backup.ts:86-103`, `client/src/pages/Editor.tsx:285-305`,
  `client/src/components/DocumentsSidebar.tsx:185-195`
- CWE-20 / A04:2021, confirmed
- `parseBackupZip` casts manifest JSON to `BackupManifest` with no shape check. A truthy non-string
  `title` (e.g. `{}`) survives `doc.title || 'Untitled Document'`, is persisted to IndexedDB, and
  crashes React on the next render (no error boundary) — a white screen on every load. The same root
  cause breaks `searchDocuments` (`.toLowerCase()` on non-strings) and `formatDistanceToNow`.
- Fix: validate manifest entries (string title/file, numeric timestamps) with a safe fallback;
  regression test importing a crafted zip.
- Status: fixed in 90585fb.

### [LOW] API-001 — 500 handler returns raw err.message (server path disclosure)
- Location: `server/app.ts:78-94`, `server/static.ts:62-66`. CWE-209 / A05:2021, confirmed.
- An fs/IO error reaching `attachErrorHandler` echoes Node's message (including absolute paths) to
  remote clients; `headersSent` returns without `next(err)`, leaving mid-stream failures hanging.
- Fix: generic message for status ≥ 500 (real message kept in the log path); `next(err)` when
  headers were already sent. Regression test included.
- Status: fixed in 8e9bbb6.

### [LOW] CONTAINERS-001 + API-004 — Network binding: listen on all interfaces; dev Vite host check disabled
- Location: `server/index.ts:41` (`app.listen(port)` → 0.0.0.0), `server/vite.ts:23`
  (`allowedHosts: true`), `vite.config.ts:51`. CWE-668 / A05:2021, confirmed (containers-001
  downgraded medium→low: the direct port serves the identical public static site, no server-side
  state; it bypasses only the proxy's TLS and access logs).
- Fix: bind to `127.0.0.1` by default with a `HOST` env override; remove `allowedHosts: true` so
  Vite's DNS-rebinding protection is restored.
- Status: fixed in 8cad05b.

### [LOW] CONTAINERS-002 — NODE_ENV unset defaults to development
- Location: `server/index.ts:39-67`, `server/vite.ts`. CWE-1188 / A05:2021, confirmed.
- Running the production bundle without `NODE_ENV` either crashes (missing dev dependency) or serves
  unbuilt source with the host check off.
- Fix: default `NODE_ENV=production` in the entrypoint when unset; the static server then fails
  fast with a clear "run npm run build first" if dist is missing.
- Status: fixed in afe7641.

### [LOW] CONTAINERS-003 — Graceful shutdown can stall forever
- Location: `server/index.ts:74-85`. CWE-1044, confirmed.
- `server.close()` waits for keep-alive connections; a single lingering client delays every restart
  until the process manager's kill timeout.
- Fix: `closeIdleConnections()` plus a 10 s force-exit timer.
- Status: fixed in 3b275ef.

### [LOW] CRYPTO-002 — Autosave/IndexedDB failures never surfaced
- Location: `client/src/hooks/useAutosave.ts:36-41`, `client/src/lib/autosave.ts`. CWE-754,
  confirmed.
- Quota/corruption errors hit `console.error` only; the user sees a neutral state and can close the
  tab, losing everything since the last successful write.
- Fix: surface failures through the existing toast system; the failing edit stays pending for
  retry (existing behaviour, kept). Regression test included.
- Status: fixed in 615f3be.

### [LOW] CRYPTO-003 — Flush-in-flight race silently clobbers a cross-tab edit
- Location: `client/src/lib/autosave.ts:48-70`, `client/src/pages/Editor.tsx:180-200`. CWE-367,
  confirmed.
- `flush()` clears `pendingContent` before the write resolves, so `hasPending()` is false for the
  in-flight window: the other tab's version is adopted and then overwritten by the completing write,
  without the MM-02 banner.
- Fix: keep `hasPending()` true until the in-flight save resolves. Regression test included.
- Status: fixed in 0c5180b.

### [LOW] CRYPTO-004 — Zip import has no decompression/size/count limits
- Location: `client/src/lib/backup.ts:81-131`. CWE-409, confirmed.
- Every manifest-listed entry (or .md file) is fully inflated into tab memory; a zip bomb OOMs the
  tab. Self-import only; no server involvement.
- Fix: cap per-entry uncompressed size and total import size (jszip exposes the metadata; loose .md
  files are checked by file size), with a clear error. Regression test included.
- Status: fixed in dd538b5.

### [LOW] API-003 — Maintainer home-dir log path hardcoded as the shipped default
- Location: `server/src/logger/index.ts:4-7`, `ecosystem.config.cjs`, `.env.example`,
  `DEPLOYMENT.md`, `README.md`, `server/AGENTS.md`, `playwright.config.ts`. CWE-798 / A05:2021,
  confirmed.
- The default `LOG_FILE` is an absolute path in the maintainer's home directory and the comment
  names another internal service. It bakes private infrastructure layout into a public project and
  is a broken default for every other operator.
- Fix: default to `<homedir>/logs/markdownmate.log` (identical file on the existing deployment,
  where the home directory is the same), and describe the log consumer generically in all public
  files. `LOG_FILE` still overrides everything.
- Status: fixed in 0755149.

### [LOW] CICD-001 — CI npm audit gate skips devDependencies, which are the shipped bundle
- Location: `.github/workflows/ci.yml:32`. CWE-1104 / A06:2021, confirmed.
- `npm audit --omit=dev` audits only the tiny Express server; react, monaco, katex, prism, jszip
  and the whole rehype chain (everything in `dist/public/assets`) are devDependencies invisible to
  the gate. 0 vulnerabilities today on either side — this is a detection gap, not exposure.
- Fix: run the full `npm audit --audit-level=high` in CI.
- Status: fixed in ecb3505.

### [LOW] SECRETS-002 — .gitignore misses Vite's non-local env files
- Location: `.gitignore`. CWE-538, confirmed. `.env.development` / `.env.production` are loadable by
  Vite and not ignored; any `VITE_`-prefixed secret in them would be committed and baked into the
  public bundle. No such files exist today.
- Fix: add both patterns (`.env.example` stays tracked).
- Status: fixed in 8ef1953.

### [LOW] WEB-001 — Exported HTML loads the KaTeX stylesheet from a CDN without SRI
- Location: `client/src/lib/export.ts:38-41, 198-216`. CWE-353, confirmed.
- Exported files are opened from `file://` (no page CSP); a CDN or package compromise would inject
  CSS into every exported document ever shared.
- Fix: add `integrity` (sha384 of the pinned katex.min.css) + `crossorigin` to the link tag;
  regression test included.
- Status: fixed in 3f37168.

### [LOW] WEB-003 — e2e header tests do not pin the strict CSP directives
- Location: `tests/e2e/headers.spec.ts:10-40`. CWE-693, confirmed.
- A script-src regression (e.g. `'unsafe-inline'`) would pass CI today; only header counts and
  img-src are asserted.
- Fix: assert the exact production CSP shape (`script-src 'self'`, `object-src 'none'`,
  `connect-src 'self'`, `frame-ancestors 'none'`, `style-src 'self' 'unsafe-inline'`).
- Status: fixed in 24e6457.

### [INFO] fixed as cheap prevention
- **API-006 — `/api/health` lacks Cache-Control**: a caching intermediary could serve a stale
  health response. Fix: `Cache-Control: no-store` on the health handler (one line + test).
- Status: fixed in e484e4e.

### [INFO] recorded, no action required (see §8/§9)
- API-002 (downgraded): winston file has no rotation — the per-request vector was disproven (request
  lines go to console only); the winston file receives startup/error lines only. Rotation left as an
  operator decision because an external log consumer tails the file.
- API-005: no rate limiting — acceptable for a single read-only health route.
- CICD-002: no release workflow yet — planned as part of the v4.0.0 release work.
- CICD-003: no CODEOWNERS / review requirement — single-maintainer repo; strict CI still gates main.
- CICD-004: historical deploy.yml used floating tags — deleted long ago, no secrets, no residual risk.
- CRYPTO-005: trash retention edge cases (non-number `deletedAt` never purged; Empty Trash uses the
  in-memory list) — correctness polish, no security impact.
- DEPS-001 (downgraded): the `dompurify` npm override for monaco-editor is inert (monaco vendors its
  own copy, and no DOMPurify ships in the bundle at all). Kept per the maintainer's documented
  upgrade policy; tracked with monaco upgrades.
- DEPS-003: two dependencies ship install scripts (esbuild, fsevents) — standard, lockfile-pinned.
- DEPS-004: Dependabot PR #77 (express 4→5) is open and green — needs the explicit migration pass
  that the v4.0.0 release branch performs.
- LOG-003: the /api request log line includes `req.originalUrl` (query strings) in console output —
  no user data exists to leak; worst case is noise.
- WEB-004: `img-src https:` auto-loads remote images in the preview (documented design decision).
- LOG-005: prose in docs and the About modal references the internal host name and homelab
  details — already public, recon-aid only; rewrite is a product/ops decision, deferred to the
  maintainer. The internal host name in the e2e test's code comment was removed with the WEB-003
  commit (24e6457); the user-facing prose (README, About modal, CHANGELOG) is left to the maintainer.
  **Resolved after the audit:** the README and About modal were reworded in 4.0.0, and the
  remaining CHANGELOG and docs/archive mentions were removed in a follow-up docs commit.

## 5. Route / endpoint access matrix

| Method | Path | Auth required | Authorization check | Notes |
|--------|------|---------------|---------------------|-------|
| GET | `/` | none (no auth in app) | n/a | app shell; helmet headers; no-cache |
| GET | `/editor` | none | n/a | same app shell |
| GET | `/assets/*` | none | n/a | immutable 1y cache; missing files → plain-text 404 (never the HTML shell) |
| GET | any other path | none | n/a | app shell with **404 status**; client renders NotFound |
| GET | `/api/health` | none | n/a | static JSON; now `Cache-Control: no-store` |

No POST/PUT/DELETE routes exist; no body-parsing middleware anywhere; no parameters are read.

## 6. Dependency summary

- `npm audit` (full): 0 vulnerabilities across 693 packages; independent `trivy fs` scan: 0.
- All three `package.json` overrides verified still needed: `katex $katex` (rehype-katex would pull
  a vulnerable 0.16.x), `postcss-selector-parser 6.1.6` pin (typography plugin pins a vulnerable
  6.0.10), `dompurify 3.4.18` (inert for the shipped bundle, kept per upgrade policy).
- Lockfile in sync, all entries integrity-hashed, no git-URL/tarball deps, no nested duplicates of
  security-sensitive packages.

## 7. Positive observations

- The markdown → HTML chain is genuinely defense-in-depth: raw HTML is dropped twice
  (`allowDangerousHtml: false` + GitHub-grade `defaultSchema`), KaTeX runs after sanitize with
  `trust: false`, and the single `dangerouslySetInnerHTML` sink is fed only by this pipeline.
- The production CSP is strict (`script-src 'self'`, no eval, no remote scripts) and the dev-only
  inline hash fails closed when `NODE_ENV` is anything other than exactly `development`.
- All CI actions SHA-pinned and verified against their tags; `permissions: contents: read`;
  `persist-credentials: false`; no `pull_request_target`; artifact upload only on failure.
- Secret scanning and push protection enabled (0 alerts); full git history clean; `.env` never
  committed.
- The client bundle contains no secrets and no source maps; Monaco is bundled locally (no CDN
  supply-chain path); every ID is `crypto.randomUUID()`; no `Math.random` anywhere.

## 8. Recommendations beyond this PR

- Add a `release.yml` with SHA-pinned actions, an audit gate and attestations (planned as part of
  the v4.0.0 release work).
- ~~Revisit the About-modal/docs prose that references the internal homelab (LOG-005)~~ — done
  after 4.0.0 (see §4).
- If a stateful API endpoint is ever introduced, add rate limiting then (API-005).
- Keep following the express 5 migration guide when the open Dependabot major is handled in the
  planned release branch (DEPS-004).

## 9. Out-of-scope observations

- `docs/archive/` (excluded from the audit) contains archived planning files that reference the
  historical deployment hostname. History/hygiene only; not changed here.

## Appendix A — Rejected findings

None. All 38 raw findings were either confirmed, downgraded or merged; none were rejected as false
positives outright. Three were materially corrected during verification:
- The "shipped bundle contains vendored DOMPurify 3.4.15" claim is false — no DOMPurify of any
  version ships in `dist/public/assets`.
- The "each /api request grows the winston file" claim is false — request lines go to the console
  helper only.
- The 0.0.0.0 bind is real but serves the identical public static site with identical headers, so
  its severity is low, not medium.

## Appendix B — Raw tool output summary

- `npm audit --json` / `npm audit --omit=dev --json`: 0 vulnerabilities (both).
- `trivy fs --scanners vuln` (official Docker image): 0 vulnerabilities.
- Git history pattern scan (`git log -p --all` + secret patterns + entropy heuristics): no hits.
- GitHub secret scanning API: 0 alerts; push protection enabled.
- Local production-build smoke: 52 screenshot states, 0 unexpected console errors.
