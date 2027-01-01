// INJECTION-001 (2027-01-01 audit): the preview and the HTML export render
// through a worker with a time budget, so a document that takes tens of
// seconds to parse can no longer freeze the tab. These tests drive the
// queue, timeout and restart logic with a fake worker.
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  createMarkdownRenderer,
  RenderSupersededError,
  RenderTimeoutError,
} from "./renderMarkdown";
import type { RenderRequest } from "./markdown.worker";

class FakeWorker {
  static created: FakeWorker[] = [];
  onmessage: ((event: MessageEvent) => void) | null = null;
  onerror: ((event: ErrorEvent) => void) | null = null;
  terminated = false;
  received: RenderRequest[] = [];
  constructor() {
    FakeWorker.created.push(this);
  }
  postMessage(request: RenderRequest) {
    this.received.push(request);
  }
  terminate() {
    this.terminated = true;
  }
  reply(id: number, html: string) {
    this.onmessage?.({ data: { id, html } } as MessageEvent);
  }
}

const factory = () => new FakeWorker() as unknown as Worker;

afterEach(() => {
  FakeWorker.created = [];
  vi.useRealTimers();
});

describe("createMarkdownRenderer", () => {
  it("resolves with the worker's html and passes sourceLines through", async () => {
    const renderer = createMarkdownRenderer(factory, 1000);
    const result = renderer.render("# hi", { sourceLines: true });
    const w = FakeWorker.created[0];
    expect(w.received[0]).toMatchObject({ markdown: "# hi", sourceLines: true });
    w.reply(w.received[0].id, "<h1>hi</h1>");
    await expect(result).resolves.toBe("<h1>hi</h1>");
  });

  it("stops a worker that runs past the budget and starts a fresh one for the next render", async () => {
    vi.useFakeTimers();
    const renderer = createMarkdownRenderer(factory, 1000);
    const slow = renderer.render("*a".repeat(50_000));
    const first = FakeWorker.created[0];
    vi.advanceTimersByTime(1001);
    await expect(slow).rejects.toBeInstanceOf(RenderTimeoutError);
    expect(first.terminated).toBe(true);

    const next = renderer.render("ok");
    expect(FakeWorker.created).toHaveLength(2);
    const second = FakeWorker.created[1];
    second.reply(second.received[0].id, "<p>ok</p>");
    await expect(next).resolves.toBe("<p>ok</p>");
  });

  it("runs one render at a time and lets a newer request replace a waiting one", async () => {
    const renderer = createMarkdownRenderer(factory, 1000);
    const a = renderer.render("a");
    const b = renderer.render("b");
    const c = renderer.render("c");
    const w = FakeWorker.created[0];
    expect(w.received.map((r) => r.markdown)).toEqual(["a"]);
    await expect(b).rejects.toBeInstanceOf(RenderSupersededError);

    w.reply(w.received[0].id, "A");
    await expect(a).resolves.toBe("A");
    expect(w.received.map((r) => r.markdown)).toEqual(["a", "c"]);
    w.reply(w.received[1].id, "C");
    await expect(c).resolves.toBe("C");
  });

  it("ignores a late answer from a render that already timed out", async () => {
    vi.useFakeTimers();
    const renderer = createMarkdownRenderer(factory, 1000);
    const slow = renderer.render("slow");
    const w = FakeWorker.created[0];
    vi.advanceTimersByTime(1001);
    await expect(slow).rejects.toBeInstanceOf(RenderTimeoutError);
    expect(() => w.reply(w.received[0].id, "late")).not.toThrow();
  });

  it("renders on the calling thread when no worker is available", async () => {
    const renderer = createMarkdownRenderer(null);
    await expect(renderer.render("**b**")).resolves.toContain("<strong>b</strong>");
  });
});
