/**
 * Contract test for the self-host instructions (DEPS-002, 2027-01-01 audit).
 *
 * The docs are the install chain for anyone who self-hosts MarkdownMate, so
 * a step that runs third-party package code as root is a finding even though
 * it is "only documentation". These assertions keep such a step from coming
 * back.
 */
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const read = (rel: string) => readFileSync(fileURLToPath(new URL(`../${rel}`, import.meta.url)), "utf8");
const docs = { "README.md": read("README.md"), "DEPLOYMENT.md": read("DEPLOYMENT.md") };

describe("self-host docs", () => {
  it("never install npm packages as root", () => {
    for (const [name, text] of Object.entries(docs)) {
      expect(text, `${name} must not run npm as root`).not.toMatch(/sudo\s+(-\S+\s+)*npm\b/);
      expect(text, `${name} must not run npx as root`).not.toMatch(/sudo\s+(-\S+\s+)*npx\b/);
    }
  });

  it("pin the pm2 version and skip install scripts", () => {
    const installs = [...docs["DEPLOYMENT.md"].matchAll(/npm install -g[^\n]*pm2[^\n]*/g)].map((m) => m[0]);
    expect(installs.length).toBeGreaterThan(0);
    for (const line of installs) {
      expect(line).toMatch(/pm2@\d+\.\d+\.\d+/);
      expect(line).toContain("--ignore-scripts");
    }
  });

  // CONTAINERS-001 (2027-01-01 audit): dotenv never overrides a variable that
  // is already set, but `node dist/index.js` has none set, so a .env copied
  // from a NODE_ENV=development example turned production into the Vite dev
  // server (transformed source, absolute paths, dev-only CSP hash).
  it("ship an .env.example that keeps the server in production", () => {
    const example = read(".env.example");
    const value = /^\s*NODE_ENV\s*=\s*(\S+)/m.exec(example)?.[1];
    expect(value === undefined || value === "production", `NODE_ENV=${value}`).toBe(true);
  });
});
