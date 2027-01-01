// @vitest-environment jsdom
// LOGIC-001 (2027-01-01 audit): importing several documents while one is open
// used to overwrite every imported document but the last with the open
// document's text. createDocument() switched the store's open document before
// the Editor had switched its own text, so the autosave wrote the old text
// into each new document as the next one was created.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { IDBFactory } from "fake-indexeddb";
import { useDocumentsStore, __resetDbForTests } from "@/stores/useDocumentsStore";

vi.mock("@/modules/editor/SplitView", () => ({
  SplitView: () => <div data-testid="split-view" />,
}));
vi.mock("@/modules/editor/StatusBar", () => ({ StatusBar: () => <div /> }));
vi.mock("@/modules/about", () => ({ AboutModal: () => null }));
vi.mock("@/hooks/useTheme", () => ({ useTheme: () => ({ theme: "light", toggleTheme: () => {} }) }));

import Editor from "./Editor";

beforeEach(() => {
  globalThis.indexedDB = new IDBFactory();
  __resetDbForTests();
  useDocumentsStore.setState({ documents: [], trash: [], currentDocument: null, hasLoadedInitialDocuments: false });
});
afterEach(() => cleanup());

// Longer than the 500 ms autosave debounce, so any stray write has landed.
const settle = () => new Promise((r) => setTimeout(r, 900));

describe("LOGIC-001: importing several documents while one is open", () => {
  it("keeps each imported document's own content and leaves the open one untouched", async () => {
    const { container } = render(<Editor />);
    await waitFor(() => expect(screen.getByTestId("split-view")).toBeInTheDocument());
    const open = useDocumentsStore.getState().currentDocument!;
    const openContent = open.content;

    const input = container.querySelector('input[type="file"]') as HTMLInputElement;
    const files = [1, 2, 3].map((n) => new File([`IMPORTED-${n}`], `imp${n}.md`, { type: "text/markdown" }));
    await act(async () => {
      fireEvent.change(input, { target: { files } });
    });
    await waitFor(() => expect(useDocumentsStore.getState().documents).toHaveLength(4));
    await act(settle);

    const store = useDocumentsStore.getState();
    for (const n of [1, 2, 3]) {
      const doc = store.documents.find((d) => d.title === `imp${n}`)!;
      const stored = await store.getDocument(doc.id);
      expect(stored?.content, `imp${n}`).toBe(`IMPORTED-${n}`);
    }
    expect((await store.getDocument(open.id))?.content).toBe(openContent);
    // The last imported document is the one that is open afterwards.
    expect(useDocumentsStore.getState().currentDocument?.title).toBe("imp3");
  });
});
