/**
 * DEPS-001 (2027-01-01 audit): the check that the shipped bundle has no
 * outdated DOMPurify copy must recognise DOMPurify's minified signature.
 */
import { describe, expect, it } from "vitest";
// @ts-expect-error plain ESM build script without type declarations
import { findDompurifyVersions } from "../scripts/check-bundled-dompurify.mjs";

describe("findDompurifyVersions", () => {
  it("finds the version in minified and unminified output", () => {
    expect(findDompurifyVersions("if(t.version=`3.4.17`,t.removed=[],!e||!")).toEqual(["3.4.17"]);
    expect(findDompurifyVersions('DOMPurify.version = "3.5.1";\n  DOMPurify.removed = [];')).toEqual(["3.5.1"]);
  });

  it("ignores unrelated version fields", () => {
    expect(findDompurifyVersions('pkg.version="1.2.3",pkg.name="x"')).toEqual([]);
  });
});
