// Time-boxed markdown rendering for the preview and the HTML export
// (INJECTION-001). In the browser the work runs in a dedicated worker. A render
// that takes longer than the budget terminates that worker (the only way to
// stop a synchronous parse) and rejects with RenderTimeoutError, so a crafted
// document can no longer freeze the tab on every load. Where Worker is not
// available (unit tests under node/jsdom) it falls back to markdownToHtml on
// the calling thread.
//
// One render runs at a time. A request that arrives while one is running waits;
// a newer request replaces a waiting one (the preview only needs the latest
// text), and the replaced one rejects with RenderSupersededError. The budget
// timer starts when a render is handed to the worker, not while it waits.
import { markdownToHtml, type MarkdownToHtmlOptions } from './markdown';
import type { RenderRequest, RenderResponse } from './markdown.worker';

/** A normal long document renders in well under a second; this leaves room for slow devices. */
export const RENDER_BUDGET_MS = 4000;

export class RenderTimeoutError extends Error {
  constructor(budgetMs: number) {
    super(`Rendering took longer than ${budgetMs} ms and was stopped.`);
    this.name = 'RenderTimeoutError';
  }
}

export class RenderSupersededError extends Error {
  constructor() {
    super('A newer render replaced this one.');
    this.name = 'RenderSupersededError';
  }
}

interface Job {
  id: number;
  markdown: string;
  sourceLines: boolean;
  resolve: (html: string) => void;
  reject: (error: unknown) => void;
}

export interface MarkdownRenderer {
  render: (markdown: string, options?: MarkdownToHtmlOptions) => Promise<string>;
  dispose: () => void;
}

/**
 * Build a renderer around a worker factory. The factory is injectable so the
 * timeout, queue and restart logic can be tested without a browser. A null
 * factory renders on the calling thread.
 */
export function createMarkdownRenderer(
  makeWorker: (() => Worker) | null,
  budgetMs = RENDER_BUDGET_MS,
): MarkdownRenderer {
  let worker: Worker | null = null;
  let nextId = 1;
  let running: Job | null = null;
  let waiting: Job | null = null;
  let timer: ReturnType<typeof setTimeout> | null = null;

  const stopWorker = () => {
    worker?.terminate();
    worker = null;
  };

  const clearTimer = () => {
    if (timer !== null) {
      clearTimeout(timer);
      timer = null;
    }
  };

  const finish = (job: Job, outcome: { html: string } | { error: unknown }) => {
    if (running !== job) return;
    clearTimer();
    running = null;
    if ('html' in outcome) job.resolve(outcome.html);
    else job.reject(outcome.error);
    startNext();
  };

  const getWorker = (factory: () => Worker): Worker => {
    if (worker) return worker;
    const w = factory();
    w.onmessage = (event: MessageEvent<RenderResponse>) => {
      const data = event.data;
      if (!running || data.id !== running.id) return;
      finish(running, 'html' in data ? { html: data.html } : { error: new Error(data.error) });
    };
    w.onerror = (event) => {
      event.preventDefault();
      stopWorker();
      if (running) finish(running, { error: new Error(event.message || 'Markdown worker failed') });
    };
    worker = w;
    return w;
  };

  function startNext() {
    if (running || !waiting || !makeWorker) return;
    const job = waiting;
    waiting = null;
    running = job;
    const w = getWorker(makeWorker);
    timer = setTimeout(() => {
      // Stuck in a slow parse: stopping the worker is the only way out. The
      // next render starts a fresh one.
      stopWorker();
      finish(job, { error: new RenderTimeoutError(budgetMs) });
    }, budgetMs);
    const request: RenderRequest = { id: job.id, markdown: job.markdown, sourceLines: job.sourceLines };
    w.postMessage(request);
  }

  const render = (markdown: string, options: MarkdownToHtmlOptions = {}): Promise<string> => {
    if (!makeWorker) return markdownToHtml(markdown, options);
    return new Promise<string>((resolve, reject) => {
      if (waiting) waiting.reject(new RenderSupersededError());
      waiting = { id: nextId++, markdown, sourceLines: options.sourceLines === true, resolve, reject };
      startNext();
    });
  };

  return {
    render,
    dispose: () => {
      clearTimer();
      stopWorker();
      const error = new Error('Markdown renderer disposed');
      running?.reject(error);
      waiting?.reject(error);
      running = null;
      waiting = null;
    },
  };
}

async function defaultFactory(): Promise<(() => Worker) | null> {
  if (typeof Worker === 'undefined') return null;
  const { default: MarkdownWorker } = await import('./markdown.worker?worker');
  return () => new MarkdownWorker();
}

const renderers = new Map<string, Promise<MarkdownRenderer>>();

/**
 * Render with a shared worker-backed renderer. Each `channel` has its own
 * worker and queue, so an HTML export never replaces a waiting preview render.
 */
export function renderMarkdown(
  markdown: string,
  options?: MarkdownToHtmlOptions,
  channel: 'preview' | 'export' = 'preview',
): Promise<string> {
  let ready = renderers.get(channel);
  if (!ready) {
    ready = defaultFactory().then((factory) => createMarkdownRenderer(factory));
    renderers.set(channel, ready);
  }
  return ready.then((renderer) => renderer.render(markdown, options));
}
