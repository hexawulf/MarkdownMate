/**
 * Contract test for .github/workflows/release.yml.
 *
 * The release workflow is the only thing allowed to publish GitHub releases
 * (never `gh release create` by hand), so its security-relevant shape is
 * pinned here: trigger, least-privilege checkout, job-level permissions for
 * attestations, SHA-pinned actions, the audit gate, the version==tag check,
 * the assets (dist tarball + CycloneDX SBOM + SHA256SUMS), the no-.env
 * assertion on the tarball, and CHANGELOG-sourced notes.
 */
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const workflowPath = fileURLToPath(new URL("../.github/workflows/release.yml", import.meta.url));
const workflow = readFileSync(workflowPath, "utf8");

describe("release workflow contract", () => {
  it("triggers only on v* tags", () => {
    expect(workflow).toMatch(/on:\s*\n\s*push:\s*\n\s*tags:\s*\["v\*"\]/);
  });

  it("keeps the workflow-level permission read-only and grants write scopes at job level", () => {
    expect(workflow).toMatch(/^permissions:\s*\n\s*contents: read\s*$/m);
    const job = workflow.split("  release:")[1];
    expect(job).toMatch(/permissions:\s*\n\s*contents: write\s*\n\s*id-token: write\s*\n\s*attestations: write/);
  });

  it("pins every action to a full SHA and does not persist credentials", () => {
    const uses = [...workflow.matchAll(/uses: (\S+)/g)].map((m) => m[1]);
    expect(uses.length).toBeGreaterThan(0);
    for (const ref of uses) {
      expect(ref, `action ${ref} must be SHA-pinned`).toMatch(/@[0-9a-f]{40}/);
    }
    expect(workflow).toContain("persist-credentials: false");
  });

  it("runs the dependency audit gate before building", () => {
    expect(workflow).toContain("npm audit --audit-level=high");
    expect(workflow.indexOf("npm audit")).toBeLessThan(workflow.indexOf("npm run build"));
  });

  it("asserts package.json version equals the tag", () => {
    expect(workflow).toMatch(/version="\$\{RELEASE_TAG#v\}"/);
    expect(workflow).toMatch(/package\.json"\)\.version !== process\.argv\[1\]/);
  });

  it("builds the dist tarball, a CycloneDX SBOM and SHA256SUMS", () => {
    expect(workflow).toContain("tar -czf \"release/markdownmate-${RELEASE_TAG}.tar.gz\" dist");
    expect(workflow).toContain("--sbom-format=cyclonedx");
    expect(workflow).toContain("sha256sum \"markdownmate-${RELEASE_TAG}.tar.gz\"");
  });

  it("asserts the tarball contains no .env files", () => {
    expect(workflow).toMatch(/tar -tzf[\s\S]*grep -E '\(\^\|\/\)\\\.env'/);
  });

  it("attests the assets and publishes with --verify-tag from CHANGELOG notes", () => {
    expect(workflow).toContain("actions/attest@");
    expect(workflow).toContain("gh release create");
    expect(workflow).toContain("--verify-tag");
    expect(workflow).toContain("--notes-file release-notes.md");
    expect(workflow).toMatch(/awk[\s\S]*heading="## \[\$version\]"[\s\S]*CHANGELOG\.md/);
  });

  it("checks the DOMPurify copy in the built bundle before packaging (DEPS-001)", () => {
    const check = workflow.indexOf("node scripts/check-bundled-dompurify.mjs");
    expect(check).toBeGreaterThan(workflow.indexOf("npm run build"));
    expect(check).toBeLessThan(workflow.indexOf("tar -czf"));
  });

  it("releases only a tag on main whose CI check passed, before anything is built (CICD-002)", () => {
    const gate = workflow.indexOf("Tag points at a CI-green commit on main");
    expect(gate).toBeGreaterThan(-1);
    expect(gate).toBeLessThan(workflow.indexOf("npm ci"));
    expect(workflow).toContain('git merge-base --is-ancestor "$GITHUB_SHA" FETCH_HEAD');
    expect(workflow).toContain("check-runs?check_name=check");
    expect(workflow).toMatch(/success\) echo "CI check passed/);
    expect(workflow).toContain("fetch-depth: 0");
    expect(workflow.split("  release:")[1]).toMatch(/checks: read/);
  });

  it("restores no dependency cache in the publishing job (CICD-001)", () => {
    expect(workflow).not.toMatch(/^\s*cache:/m);
    expect(workflow).toContain("package-manager-cache: false");
    expect(workflow).not.toContain("actions/cache");
  });

  it("never widens the audit to ignore failures", () => {
    expect(workflow).not.toMatch(/npm (audit|test)[^\n]*--force/);
    expect(workflow).not.toContain("continue-on-error: true");
  });
});
