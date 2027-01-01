/**
 * Dev-server file access (AUTHZ-001, 2027-01-01 audit). `server.fs.deny`
 * replaces Vite's default deny list instead of adding to it. The config had
 * only "**\/.*", which dropped the defaults for key and certificate files,
 * .npmrc and the contents of .git/, so a reachable dev server could hand them
 * out through /@fs/.
 */
import { describe, expect, it } from "vitest";
import config from "../vite.config";

// Vite 8.4.5 server.fs.deny defaults (node_modules/vite/dist/node/chunks/node.js).
const VITE_DEFAULT_DENY = [
  ".env",
  ".env.*",
  "*.{crt,pem,key,p12,pfx,cer,der}",
  ".npmrc",
  ".yarnrc.yml",
  "**/.git/**",
];

describe("vite dev server config", () => {
  it("keeps every Vite default in server.fs.deny", () => {
    const deny = config.server?.fs?.deny ?? [];
    for (const pattern of VITE_DEFAULT_DENY) expect(deny).toContain(pattern);
    expect(config.server?.fs?.strict).toBe(true);
  });

  it("does not listen on every interface by default", () => {
    expect(config.server?.host).toBeUndefined();
  });
});
