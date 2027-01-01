// @vitest-environment jsdom
// Store tests (MM step 0 harness check + MM-02/MM-05 coverage added later).
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { IDBFactory } from "fake-indexeddb";
import { MAX_TITLE_LENGTH, useDocumentsStore, __resetDbForTests, type Document } from "./useDocumentsStore";

// Reset the in-memory IndexedDB and the zustand store between tests so each
// test starts from an empty database.
async function resetDbAndStore() {
  globalThis.indexedDB = new IDBFactory();
  __resetDbForTests();
  useDocumentsStore.setState({
    documents: [],
    trash: [],
    currentDocument: null,
    hasLoadedInitialDocuments: false,
  });
}

beforeEach(async () => {
  await resetDbAndStore();
});

afterEach(async () => {
  await resetDbAndStore();
});

describe("useDocumentsStore basics", () => {
  it("creates and loads a document", async () => {
    const store = useDocumentsStore.getState();
    const doc = await store.createDocument("Test", "# Hi");
    expect(doc.title).toBe("Test");

    await useDocumentsStore.getState().loadDocuments();
    const docs = useDocumentsStore.getState().documents;
    expect(docs.some((d) => d.id === doc.id)).toBe(true);
  });
});

describe("MM-02: single-transaction writes + broadcast", () => {
  it("a rename then a content update keeps both (each write reads the latest)", async () => {
    const store = useDocumentsStore.getState();
    const doc = await store.createDocument("Original", "original content");

    // Sequential, as a rename followed by an autosave of the editor content.
    // Because updateDocument reads-merges-writes in one transaction, the
    // content write sees the renamed title and preserves it.
    await store.updateDocument(doc.id, { title: "Renamed" });
    await store.updateDocument(doc.id, { content: "new content" });

    const fresh = await useDocumentsStore.getState().getDocument(doc.id);
    expect(fresh?.title).toBe("Renamed");
    expect(fresh?.content).toBe("new content");
  });

  it("broadcasts an update that another listener can observe", async () => {
    const received: unknown[] = [];
    const ch = new BroadcastChannel("markdownmate");
    ch.onmessage = (e) => received.push(e.data);

    const store = useDocumentsStore.getState();
    const doc = await store.createDocument("Doc", "x");
    await store.updateDocument(doc.id, { content: "y" });

    // Let the channel deliver.
    await new Promise((r) => setTimeout(r, 10));
    ch.close();
    expect(received.some((m) => (m as { id: string }).id === doc.id)).toBe(true);
  });
});

describe("MM-08: an updated document moves to the top of the list", () => {
  it("updateDocument hoists the document to the front", async () => {
    const store = useDocumentsStore.getState();
    const a = await store.createDocument("A", "a");
    const b = await store.createDocument("B", "b");
    // b is newest, so it is first; a is second.
    expect(useDocumentsStore.getState().documents[0].id).toBe(b.id);

    await useDocumentsStore.getState().updateDocument(a.id, { content: "a2" });
    expect(useDocumentsStore.getState().documents[0].id).toBe(a.id);
  });
});

describe("updateDocument on a trashed document", () => {
  it("keeps it out of the active list (pending autosave flushed after a delete)", async () => {
    const store = useDocumentsStore.getState();
    const doc = await store.createDocument("Doomed", "draft");
    await store.softDeleteDocument(doc.id);

    await useDocumentsStore.getState().updateDocument(doc.id, { content: "draft + last edit" });

    expect(useDocumentsStore.getState().documents.some((d) => d.id === doc.id)).toBe(false);
    const fresh = await useDocumentsStore.getState().getDocument(doc.id);
    expect(fresh?.isDeleted).toBe(true);
    expect(fresh?.content).toBe("draft + last edit");
  });
});

// INJECTION-004 (2027-01-01 audit): titles had no length limit, so an
// imported manifest or a pasted rename could store a multi-MB title that the
// sidebar, search and every export then had to process.
describe("INJECTION-004: titles are capped", () => {
  it("cuts long titles on create and on rename", async () => {
    const store = useDocumentsStore.getState();
    const doc = await store.createDocument("t".repeat(10_000), "body");
    expect(doc.title).toHaveLength(MAX_TITLE_LENGTH);

    await useDocumentsStore.getState().updateDocument(doc.id, { title: "r".repeat(10_000) });
    const stored = await useDocumentsStore.getState().getDocument(doc.id);
    expect(stored?.title).toHaveLength(MAX_TITLE_LENGTH);
  });

  it("caps duplicated titles and keeps the copy suffix", async () => {
    const store = useDocumentsStore.getState();
    const short = await store.createDocument("Notes", "body");
    expect((await store.duplicateDocument(short.id)).title).toBe("Notes (Copy)");

    const long = await store.createDocument("t".repeat(MAX_TITLE_LENGTH), "body");
    const copy = await store.duplicateDocument(long.id);
    const expected = "t".repeat(MAX_TITLE_LENGTH - " (Copy)".length) + " (Copy)";
    expect(copy.title).toBe(expected);
    expect((await store.getDocument(copy.id))?.title).toBe(expected);
  });
});

// INJECTION-005 / LOGIC-001: an import adds all documents in one transaction
// and one list update, and does not change the open document.
describe("importDocuments", () => {
  it("adds every document in one call and leaves the open document alone", async () => {
    const open = await useDocumentsStore.getState().createDocument("Open", "mine");
    useDocumentsStore.getState().setCurrentDocument(open);
    const created = await useDocumentsStore.getState().importDocuments([
      { title: "One", content: "1" },
      { title: "", content: "2" },
      { title: "t".repeat(500), content: "3" },
    ]);
    expect(created.map((d) => d.title)).toEqual(["One", "Untitled Document", "t".repeat(MAX_TITLE_LENGTH)]);
    const state = useDocumentsStore.getState();
    expect(state.currentDocument?.id).toBe(open.id);
    expect(state.documents).toHaveLength(4);
    for (const d of created) expect((await state.getDocument(d.id))?.content).toBe(d.content);
    expect(new Set(created.map((d) => d.id)).size).toBe(3);
  });
});

describe("tags", () => {
  it("setTags stores a cleaned list and search finds it", async () => {
    const doc = await useDocumentsStore.getState().createDocument("Doc", "body");
    await useDocumentsStore.getState().setTags(doc.id, ["Work", " work ", "", "Ideas"]);
    expect((await useDocumentsStore.getState().getDocument(doc.id))?.tags).toEqual(["Work", "Ideas"]);
    expect(useDocumentsStore.getState().searchDocuments("idea").map((d) => d.id)).toEqual([doc.id]);
  });

  it("importDocuments keeps imported tags", async () => {
    const [created] = await useDocumentsStore.getState().importDocuments([{ title: "T", content: "c", tags: ["a", "a", "b"] }]);
    expect(created.tags).toEqual(["a", "b"]);
  });

  it("search does not crash on a record without tags (older data)", async () => {
    useDocumentsStore.setState({
      documents: [{ id: "x", title: "Old", content: "", createdAt: 0, updatedAt: 0 } as unknown as Document],
    });
    expect(useDocumentsStore.getState().searchDocuments("old")).toHaveLength(1);
    expect(useDocumentsStore.getState().searchDocuments("nothing-matches")).toHaveLength(0);
  });
});
