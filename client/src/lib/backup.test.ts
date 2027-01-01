// MM-04: export-all / import round trip.
import { describe, expect, it } from "vitest";
import { buildBackupZip, MAX_IMPORT_DOCUMENTS, parseBackupZip, readImportFiles, type ManifestEntry } from "./backup";
import type { Document } from "@/stores/useDocumentsStore";

function doc(partial: Partial<Document>): Document {
  const now = Date.now();
  return {
    id: crypto.randomUUID(),
    title: "Untitled",
    content: "",
    createdAt: now,
    updatedAt: now,
    tags: [],
    isDeleted: false,
    ...partial,
  };
}

describe("MM-04: backup round trip", () => {
  it("export all then parse gives back the same titles and contents", async () => {
    const docs = [
      doc({ title: "First", content: "# First\n\nhello" }),
      doc({ title: "Second", content: "second body" }),
      doc({ title: "Second", content: "duplicate-title body" }), // same title → unique file names
    ];

    const zip = await buildBackupZip(docs);
    const parsed = await parseBackupZip(await zip.arrayBuffer());

    expect(parsed).toHaveLength(3);
    // Titles and contents survive, matched by content since titles can repeat.
    for (const d of docs) {
      expect(parsed.some((p) => p.title === d.title && p.content === d.content)).toBe(true);
    }
  });

  it("the zip contains a manifest.json and one .md per document", async () => {
    const docs = [doc({ title: "Doc A", content: "a" }), doc({ title: "Doc B", content: "b" })];
    const zip = await buildBackupZip(docs);
    const JSZip = (await import("jszip")).default;
    const loaded = await JSZip.loadAsync(await zip.arrayBuffer());

    expect(loaded.file("manifest.json")).toBeTruthy();
    const manifest = JSON.parse(await loaded.file("manifest.json")!.async("string"));
    expect(manifest.documents).toHaveLength(2);
    for (const entry of manifest.documents as ManifestEntry[]) {
      expect(loaded.file(entry.file)).toBeTruthy();
    }
  });

  it("falls back to loose .md files when there is no manifest", async () => {
    const JSZip = (await import("jszip")).default;
    const zip = new JSZip();
    zip.file("notes.md", "# Notes\n\nbody");
    const blob = await zip.generateAsync({ type: "arraybuffer" });

    const parsed = await parseBackupZip(blob);
    expect(parsed).toHaveLength(1);
    expect(parsed[0].title).toBe("notes");
    expect(parsed[0].content).toContain("# Notes");
  });

  it("drops manifest entries with a non-string title instead of storing them", async () => {
    // A crafted zip used to persist `title: {}` verbatim; the sidebar rendered
    // it as a React child and the app white-screened on every load after that.
    const JSZip = (await import("jszip")).default;
    const zip = new JSZip();
    zip.file(
      "manifest.json",
      JSON.stringify({
        app: "MarkdownMate",
        version: 1,
        exportedAt: Date.now(),
        documents: [
          { id: "1", title: {}, file: "bad.md", createdAt: 0, updatedAt: 0, tags: [] },
          { id: "2", title: "Good doc", file: "good.md", createdAt: 0, updatedAt: 0, tags: [] },
        ],
      }),
    );
    zip.file("bad.md", "poisoned");
    zip.file("good.md", "fine");
    const blob = await zip.generateAsync({ type: "arraybuffer" });

    const parsed = await parseBackupZip(blob);
    expect(parsed).toHaveLength(1);
    expect(parsed[0].title).toBe("Good doc");
    expect(parsed[0].content).toBe("fine");
  });

  it("falls back to .md files when the manifest is entirely invalid", async () => {
    const JSZip = (await import("jszip")).default;
    const zip = new JSZip();
    zip.file("manifest.json", JSON.stringify({ documents: "not an array" }));
    zip.file("recoverable.md", "# Still here");
    const blob = await zip.generateAsync({ type: "arraybuffer" });

    const parsed = await parseBackupZip(blob);
    expect(parsed).toHaveLength(1);
    expect(parsed[0].title).toBe("recoverable");
    expect(parsed[0].content).toContain("# Still here");
  });

  it("skips macOS __MACOSX metadata when falling back to .md files", async () => {
    const JSZip = (await import("jszip")).default;
    const zip = new JSZip();
    zip.file("notes.md", "# Notes");
    zip.file("__MACOSX/._notes.md", "AppleDouble metadata");
    const blob = await zip.generateAsync({ type: "arraybuffer" });

    const parsed = await parseBackupZip(blob);
    expect(parsed).toEqual([{ title: "notes", content: "# Notes" }]);
  });

  it("rejects a zip whose entries decompress past the import limit (zip bomb)", async () => {
    const JSZip = (await import("jszip")).default;
    const zip = new JSZip();
    // 60 MB of highly compressible text: a ~60 KB entry that used to be
    // fully inflated into tab memory with no cap.
    zip.file("bomb.md", "A".repeat(60 * 1024 * 1024));
    const blob = await zip.generateAsync({ type: "arraybuffer" });

    await expect(parseBackupZip(blob)).rejects.toThrow(/too large/i);
  });

  it("rejects a loose .md file larger than the import limit", async () => {
    const file = new File(["B".repeat(51 * 1024 * 1024)], "big.md", { type: "text/markdown" });
    await expect(readImportFiles([file])).rejects.toThrow(/too large/i);
  });
});

// INJECTION-006 (2027-01-01 audit): JSZip drops the size record of an empty
// entry, so the size pre-check treated it as unknown (= too large) and any
// backup with an empty document could not be restored.
describe("INJECTION-006: backups with an empty document", () => {
  it("round-trip through export and import", async () => {
    const docs = [doc({ title: "Notes", content: "# hi" }), doc({ title: "Empty draft", content: "" })];
    const zip = await buildBackupZip(docs);
    const parsed = await parseBackupZip(await zip.arrayBuffer());
    expect(parsed.map((p) => [p.title, p.content])).toEqual([
      ["Notes", "# hi"],
      ["Empty draft", ""],
    ]);
  });

  it("also work without a manifest", async () => {
    const JSZip = (await import("jszip")).default;
    const zip = new JSZip();
    zip.file("empty.md", "");
    zip.file("full.md", "body");
    const parsed = await parseBackupZip(await zip.generateAsync({ type: "arraybuffer" }));
    expect(parsed.map((p) => p.title).sort()).toEqual(["empty", "full"]);
  });
});

// INJECTION-003 (2027-01-01 audit): every byte an import inflates counts
// against one budget, and reading stops as soon as the budget is used up.
// Before, manifest.json was inflated without any cap (a 597 KB zip took
// 751 MB), the cap applied per file rather than per import, and an entry that
// under-declared its size was inflated in full before JSZip noticed.
describe("INJECTION-003: one bounded budget per import", () => {
  async function zipOf(files: Record<string, string>): Promise<Uint8Array> {
    const JSZip = (await import("jszip")).default;
    const zip = new JSZip();
    for (const [name, body] of Object.entries(files)) zip.file(name, body);
    return zip.generateAsync({ type: "uint8array", compression: "DEFLATE" });
  }

  it("rejects an oversized manifest.json without inflating it", async () => {
    const bytes = await zipOf({ "manifest.json": " ".repeat(6 * 1024 * 1024) + "{}" });
    await expect(parseBackupZip(bytes)).rejects.toThrow(/too large/i);
  });

  it("stops reading an entry that under-declares its size", async () => {
    const bytes = await zipOf({ "a.md": "A".repeat(50_000) });
    // Rewrite the declared uncompressed size (central directory and local
    // header) to 10 bytes, like a crafted archive would.
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    for (let i = 0; i + 4 <= bytes.length; i++) {
      const sig = view.getUint32(i, true);
      if (sig === 0x02014b50) view.setUint32(i + 24, 10, true);
      if (sig === 0x04034b50) view.setUint32(i + 22, 10, true);
    }
    await expect(parseBackupZip(bytes, 1_000)).rejects.toThrow(/too large/i);
  });

  it("counts every selected file against the same budget", async () => {
    const a = new File(["x".repeat(600)], "a.md", { type: "text/markdown" });
    const b = new File(["y".repeat(600)], "b.md", { type: "text/markdown" });
    await expect(readImportFiles([a], 1_000)).resolves.toHaveLength(1);
    await expect(readImportFiles([a, b], 1_000)).rejects.toThrow(/too large/i);
  });

  it("counts a zip and a loose file together", async () => {
    const zipBytes = await zipOf({ "z.md": "z".repeat(600) });
    const zip = new File([zipBytes.slice().buffer as ArrayBuffer], "b.zip", { type: "application/zip" });
    const md = new File(["m".repeat(600)], "m.md", { type: "text/markdown" });
    await expect(readImportFiles([zip, md], 1_000)).rejects.toThrow(/too large/i);
  });
});

// INJECTION-005 (2027-01-01 audit): a 67 KB zip whose manifest lists one
// 1-byte file a million times produced a million documents.
describe("INJECTION-005: documents per import are capped", () => {
  it("rejects a manifest with more entries than the limit", async () => {
    const JSZip = (await import("jszip")).default;
    const zip = new JSZip();
    zip.file("a.md", "a");
    const documents = Array.from({ length: MAX_IMPORT_DOCUMENTS + 1 }, (_, i) => ({ title: `d${i}`, file: "a.md" }));
    zip.file("manifest.json", JSON.stringify({ app: "MarkdownMate", version: 1, documents }));
    const bytes = await zip.generateAsync({ type: "uint8array", compression: "DEFLATE" });
    await expect(parseBackupZip(bytes)).rejects.toThrow(/too many documents/i);
  });

  it("counts loose files and zips together", async () => {
    const files = Array.from({ length: MAX_IMPORT_DOCUMENTS + 1 }, (_, i) => new File(["x"], `n${i}.md`, { type: "text/markdown" }));
    await expect(readImportFiles(files)).rejects.toThrow(/too many documents/i);
  });
});

// Tags UI (v5): tags were already written to manifest.json, but import
// dropped them, so a restore lost every tag.
describe("tags survive export and import", () => {
  it("restores each document's tags from the manifest", async () => {
    const docs = [doc({ title: "A", content: "a", tags: ["work", "ideas"] }), doc({ title: "B", content: "b" })];
    const parsed = await parseBackupZip(await (await buildBackupZip(docs)).arrayBuffer());
    expect(parsed.map((p) => [p.title, p.tags])).toEqual([
      ["A", ["work", "ideas"]],
      ["B", []],
    ]);
  });

  it("cleans tags from an untrusted manifest", async () => {
    const JSZip = (await import("jszip")).default;
    const zip = new JSZip();
    zip.file("a.md", "a");
    zip.file(
      "manifest.json",
      JSON.stringify({ documents: [{ title: "A", file: "a.md", tags: ["ok", 42, { x: 1 }, "OK", "x".repeat(500)] }] }),
    );
    const [parsed] = await parseBackupZip(await zip.generateAsync({ type: "uint8array" }));
    expect(parsed.tags).toEqual(["ok", "x".repeat(32)]);
  });
});
