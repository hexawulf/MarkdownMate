import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createAutosaver } from "./autosave";

describe("createAutosaver", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  const setup = () => {
    const save = vi.fn<(id: string, content: string) => Promise<void>>().mockResolvedValue();
    const onSaved = vi.fn();
    const onError = vi.fn();
    const autosaver = createAutosaver({ save, debounceMs: 500, onSaved, onError });
    return { save, onSaved, onError, autosaver };
  };

  it("does not write a document just because it was opened", async () => {
    const { save, autosaver } = setup();

    autosaver.open("a", "hello");
    autosaver.change("hello");
    await vi.advanceTimersByTimeAsync(5000);

    expect(save).not.toHaveBeenCalled();
    expect(autosaver.hasPending()).toBe(false);
  });

  it("writes once after the debounce period, with the latest content", async () => {
    const { save, onSaved, autosaver } = setup();

    autosaver.open("a", "hello");
    autosaver.change("hello w");
    await vi.advanceTimersByTimeAsync(300);
    autosaver.change("hello world");
    await vi.advanceTimersByTimeAsync(499);
    expect(save).not.toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(1);
    expect(save).toHaveBeenCalledTimes(1);
    expect(save).toHaveBeenCalledWith("a", "hello world");
    expect(onSaved).toHaveBeenCalledWith("a");
  });

  it("cancels the write when the content returns to what is stored", async () => {
    const { save, autosaver } = setup();

    autosaver.open("a", "hello");
    autosaver.change("hello!");
    autosaver.change("hello");
    await vi.advanceTimersByTimeAsync(5000);

    expect(save).not.toHaveBeenCalled();
  });

  it("saves a pending edit to its own document when another one is opened", async () => {
    const { save, autosaver } = setup();

    autosaver.open("a", "first");
    autosaver.change("first, edited");
    await vi.advanceTimersByTimeAsync(100); // still inside the debounce window

    autosaver.open("b", "second");
    autosaver.change("second");
    await vi.advanceTimersByTimeAsync(5000);

    expect(save).toHaveBeenCalledTimes(1);
    expect(save).toHaveBeenCalledWith("a", "first, edited");
  });

  it("does not write the newly opened document after a switch", async () => {
    const { save, autosaver } = setup();

    autosaver.open("a", "first");
    autosaver.change("first");
    autosaver.open("b", "second");
    autosaver.change("second");
    await vi.advanceTimersByTimeAsync(5000);

    expect(save).not.toHaveBeenCalled();
  });

  it("ignores a stale frame that still shows the previous document's text", async () => {
    const { save, autosaver } = setup();

    autosaver.open("a", "first");
    autosaver.change("first");
    // The store already points at document b, the editor still holds a's text...
    autosaver.open("b", "second");
    autosaver.change("first");
    // ...and catches up within the same tick.
    autosaver.change("second");
    await vi.advanceTimersByTimeAsync(5000);

    expect(save).not.toHaveBeenCalled();
  });

  it("flush writes immediately and only once", async () => {
    const { save, autosaver } = setup();

    autosaver.open("a", "hello");
    autosaver.change("hello world");
    await autosaver.flush();
    expect(save).toHaveBeenCalledTimes(1);

    await vi.advanceTimersByTimeAsync(5000);
    await autosaver.flush();
    expect(save).toHaveBeenCalledTimes(1);
  });

  it("keeps the edit and reports the error when a write fails, then retries", async () => {
    const { save, onSaved, onError, autosaver } = setup();
    save.mockRejectedValueOnce(new Error("quota exceeded"));

    autosaver.open("a", "hello");
    autosaver.change("hello world");
    await vi.advanceTimersByTimeAsync(500);

    expect(onError).toHaveBeenCalledTimes(1);
    expect(onSaved).not.toHaveBeenCalled();
    expect(autosaver.hasPending()).toBe(true);

    await autosaver.flush();
    expect(save).toHaveBeenCalledTimes(2);
    expect(onSaved).toHaveBeenCalledWith("a");
    expect(autosaver.hasPending()).toBe(false);
  });

  it("does nothing while no document is open", async () => {
    const { save, autosaver } = setup();

    autosaver.change("orphan text");
    await autosaver.flush();
    await vi.advanceTimersByTimeAsync(5000);

    expect(save).not.toHaveBeenCalled();
  });

  it("hasPending stays true while a save is in flight (cross-tab window)", async () => {
    // A broadcast arriving while a write is in flight used to see
    // hasPending() === false, adopt the other tab's version, and then have it
    // clobbered by the completing write — no MM-02 banner.
    let resolveSave: () => void = () => {};
    const save = vi.fn<(id: string, content: string) => Promise<void>>().mockImplementation(
      () =>
        new Promise<void>((resolve) => {
          resolveSave = resolve;
        }),
    );
    const autosaver = createAutosaver({ save, debounceMs: 500 });

    autosaver.open("a", "hello");
    autosaver.change("hello world");
    const flushPromise = autosaver.flush();

    // Write started, not yet settled: this is exactly the window a
    // BroadcastChannel message lands in.
    expect(autosaver.hasPending()).toBe(true);

    resolveSave();
    await flushPromise;
    expect(autosaver.hasPending()).toBe(false);
  });

  // LOGIC-002 (2027-01-01 audit): the "Changed in another tab" banner paused
  // new changes but not the write already scheduled, so this tab overwrote
  // the other tab's edit anyway.
  it("hold stops a scheduled write and keeps the edit until released", async () => {
    const { save, autosaver } = setup();
    autosaver.open("a", "hello");
    autosaver.change("hello mine");
    autosaver.hold();
    await vi.advanceTimersByTimeAsync(5000);
    await autosaver.flush(); // e.g. the tab is hidden
    expect(save).not.toHaveBeenCalled();
    expect(autosaver.hasPending()).toBe(true);

    autosaver.change("hello mine!"); // typing while held is kept, not written
    await vi.advanceTimersByTimeAsync(5000);
    expect(save).not.toHaveBeenCalled();

    autosaver.release(); // "Keep mine"
    await autosaver.flush();
    expect(save).toHaveBeenCalledExactlyOnceWith("a", "hello mine!");
  });

  it("discard drops the held edit (Reload)", async () => {
    const { save, autosaver } = setup();
    autosaver.open("a", "hello");
    autosaver.change("hello mine");
    autosaver.hold();
    autosaver.discard("theirs");
    autosaver.release();
    autosaver.change("theirs");
    await vi.advanceTimersByTimeAsync(5000);
    await autosaver.flush();
    expect(save).not.toHaveBeenCalled();
    expect(autosaver.hasPending()).toBe(false);
  });

  // LOGIC-004: a write that failed while the user switched documents used to
  // drop the edit, although the toast said it was kept.
  it("keeps a failed write of the previous document and retries it", async () => {
    const { save, onError, autosaver } = setup();
    save.mockRejectedValueOnce(new Error("QuotaExceededError"));
    autosaver.open("a", "a0");
    autosaver.change("a1");
    autosaver.open("b", "b0"); // switch: writes a1 to A, which fails
    await vi.advanceTimersByTimeAsync(0);
    expect(onError).toHaveBeenCalledWith(expect.any(Error), "a");

    autosaver.change("b1");
    await autosaver.flush();
    expect(save.mock.calls).toEqual([
      ["a", "a1"],
      ["a", "a1"],
      ["b", "b1"],
    ]);
  });

  // LOGIC-003: a document deleted elsewhere made every later save fail
  // forever while the toast promised a retry.
  it("does not retry a write to a document that no longer exists", async () => {
    const { save, onError, autosaver } = setup();
    save.mockRejectedValue(new Error("Document not found"));
    autosaver.open("a", "a0");
    autosaver.change("a1");
    await autosaver.flush();
    expect(onError).toHaveBeenCalledTimes(1);
    await autosaver.flush();
    await vi.advanceTimersByTimeAsync(5000);
    expect(save).toHaveBeenCalledTimes(1);
    expect(autosaver.hasPending()).toBe(false);
  });

  it("runs writes one at a time, in order", async () => {
    const order: string[] = [];
    let release: () => void = () => {};
    const save = vi.fn<(id: string, content: string) => Promise<void>>().mockImplementation(async (id, content) => {
      order.push(`start ${id}:${content}`);
      if (content === "a1") await new Promise<void>((r) => (release = r));
      order.push(`end ${id}:${content}`);
    });
    const autosaver = createAutosaver({ save, debounceMs: 500 });
    autosaver.open("a", "a0");
    autosaver.change("a1");
    const first = autosaver.flush();
    autosaver.change("a2");
    const second = autosaver.flush();
    await vi.advanceTimersByTimeAsync(0);
    expect(order).toEqual(["start a:a1"]);
    release();
    await Promise.all([first, second]);
    expect(order).toEqual(["start a:a1", "end a:a1", "start a:a2", "end a:a2"]);
  });
});

