import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

// new URL(import.meta.url).pathname yields "/D:/..." on Windows, which breaks
// the build (unresolvable entry) and every dev request; fileURLToPath gives a
// real OS path. Behaviour is identical on Linux/macOS.
const rootDir = path.dirname(fileURLToPath(import.meta.url));

// The markdown preview renders in a Web Worker (client/src/lib/markdown.worker.ts,
// INJECTION-001). Vite bundles workers with the browser export conditions, and
// two packages in the pipeline have a "browser" build that needs the DOM:
// decode-named-character-reference (decodes entities through `document`) and
// hast-util-from-html-isomorphic (used by rehype-katex, parses with
// DOMParser). A worker has neither. Both publish a plain "worker" build; point
// the worker bundle at that entry.
const WORKER_ENTRY_PACKAGES = ["decode-named-character-reference", "hast-util-from-html-isomorphic"];

function workerEntry(pkg: string): string {
  const dir = path.resolve(rootDir, "node_modules", pkg);
  const manifest = JSON.parse(fs.readFileSync(path.join(dir, "package.json"), "utf8"));
  const exportsField = manifest.exports?.["."] ?? manifest.exports;
  const entry = exportsField?.worker;
  if (typeof entry !== "string") {
    throw new Error(`${pkg} no longer has a "worker" export; re-check the markdown worker build`);
  }
  return path.resolve(dir, entry);
}

const workerConditionEntries = {
  name: "markdownmate:worker-condition-entries",
  enforce: "pre" as const,
  resolveId(source: string) {
    return WORKER_ENTRY_PACKAGES.includes(source) ? workerEntry(source) : null;
  },
};

// monaco-editor vendors its own DOMPurify (3.4.17 in Monaco 0.58) and imports
// it by a relative path, so the package.json override never reached it
// (DEPS-001). Resolve that one import to the dompurify package instead, which
// the override keeps patched. Monaco uses only sanitize, addHook and
// removeAllHooks, which are stable within DOMPurify 3.x.
// scripts/check-bundled-dompurify.mjs fails the build if another copy ships.
const monacoUsesPatchedDompurify = {
  name: "markdownmate:monaco-dompurify",
  enforce: "pre" as const,
  async resolveId(this: { resolve: (id: string, importer?: string, options?: { skipSelf: boolean }) => Promise<unknown> }, source: string, importer?: string) {
    if (
      source === "./dompurify/dompurify.js" &&
      importer?.replace(/\\/g, "/").endsWith("/monaco-editor/esm/vs/base/browser/domSanitize.js")
    ) {
      return this.resolve("dompurify", importer, { skipSelf: true });
    }
    return null;
  },
};

export default defineConfig({
  plugins: [
    monacoUsesPatchedDompurify,
    react()
  ],
  resolve: {
    alias: {
      "@": path.resolve(rootDir, "client", "src"),
    },
  },
  optimizeDeps: {
    include: [
      "file-saver",
      "react",
      "react-dom",
      "wouter",
    ],
  },
  worker: {
    plugins: () => [workerConditionEntries],
  },
  root: path.resolve(rootDir, "client"),
  build: {
    outDir: path.resolve(rootDir, "dist", "public"),
    emptyOutDir: true,
    sourcemap: false,
    minify: true,
    target: "es2020",
    // The Monaco chunk is ~3.3 MB by nature; it is loaded lazily, so only warn
    // if something else grows past it.
    chunkSizeWarningLimit: 3500,
    commonjsOptions: {
      include: [/node_modules/],
      transformMixedEsModules: true,
    },
    rollupOptions: {
      onwarn(warning, warn) {
        if (warning.code === "UNRESOLVED_IMPORT") return;
        if (warning.code === "MISSING_EXPORT" && warning.exporter?.includes("react")) return;
        warn(warning);
      },
      output: {
        format: "es",
        entryFileNames: "assets/[name]-[hash].js",
        chunkFileNames: "assets/[name]-[hash].js",
        assetFileNames: "assets/[name]-[hash].[ext]",
      },
    },
  },
  server: {
    port: 5004,
    // No `host` here: a standalone `vite` dev server stays on loopback.
    fs: {
      strict: true,
      // Setting `deny` replaces Vite's default list, so repeat it (Vite 8.4
      // defaults first) before adding this project's dotfile rule (AUTHZ-001).
      deny: [
        ".env",
        ".env.*",
        "*.{crt,pem,key,p12,pfx,cer,der}",
        ".npmrc",
        ".yarnrc.yml",
        "**/.git/**",
        "**/.*",
        "**/.*/**",
      ],
    },
    middlewareMode: false,
  },
});
