/**
 * SECURITY.md must name the release line that is actually shipped (CICD-004,
 * 2027-01-01 audit). It listed only 3.5.x while 4.0.1 was current, so a
 * reporter could think the live version was unsupported. It must also use the
 * project's public contact address.
 */
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const read = (rel: string) => readFileSync(fileURLToPath(new URL(`../${rel}`, import.meta.url)), "utf8");
const policy = read("SECURITY.md");
const { version } = JSON.parse(read("package.json")) as { version: string };

describe("SECURITY.md", () => {
  it("marks the current major version as supported", () => {
    const major = version.split(".")[0];
    const supported = [...policy.matchAll(/^\|\s*([^|]+?)\s*\|\s*:white_check_mark:\s*\|/gm)].map((m) => m[1]);
    expect(supported, "supported rows").toContain(`${major}.x`);
  });

  it("gives the project contact address and no other email", () => {
    const emails = [...policy.matchAll(/[\w.+-]+@[\w-]+\.[\w.]+/g)].map((m) => m[0]);
    expect(emails.length).toBeGreaterThan(0);
    expect(new Set(emails)).toEqual(new Set(["dev@0xwulf.dev"]));
  });
});
