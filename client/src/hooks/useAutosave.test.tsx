// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, renderHook, waitFor } from "@testing-library/react";

// The store's real updateDocument writes to IndexedDB; this test only needs
// the write to reject (the quota/blocked-storage failure path).
const mockUpdate = vi.fn().mockRejectedValue(new Error("QuotaExceededError"));
vi.mock("@/stores/useDocumentsStore", () => ({
  // zustand hook: called with a selector, returns the selected state slice.
  useDocumentsStore: Object.assign(
    (selector: (state: { updateDocument: unknown }) => unknown) =>
      selector({ updateDocument: mockUpdate }),
    { subscribe: () => () => {} },
  ),
}));

import { useAutosave } from "./useAutosave";

afterEach(() => cleanup());

describe("useAutosave error surfacing", () => {
  it("calls the caller's onError when a write fails instead of only console.error", async () => {
    const onError = vi.fn();
    const { result } = renderHook(() =>
      useAutosave({
        documentId: "doc-1",
        storedContent: "stored",
        content: "stored but edited",
        debounceMs: 0,
        onError,
      }),
    );

    await result.current.saveNow();

    await waitFor(() => {
      expect(onError).toHaveBeenCalledTimes(1);
    });
  });
});
