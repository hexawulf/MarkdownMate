// Renders markdown off the main thread (INJECTION-001). The unified pipeline
// (remark-parse, GFM, KaTeX, Prism) has inputs whose cost grows with the
// square of their size: 100 KB of "*a" takes tens of seconds. In a worker that
// only delays the preview. The renderer in ./renderMarkdown.ts stops the
// worker once it runs past its time budget, so the editor stays usable.
import { markdownProcessor, markdownProcessorWithSourceLines } from './markdownProcessor';

export interface RenderRequest {
  id: number;
  markdown: string;
  sourceLines: boolean;
}

export type RenderResponse = { id: number; html: string } | { id: number; error: string };

// The project compiles with the DOM lib, where `self.postMessage` is the
// window signature; this file only ever runs as a dedicated worker.
const scope = self as unknown as {
  onmessage: ((event: MessageEvent<RenderRequest>) => void) | null;
  postMessage: (message: RenderResponse) => void;
};

scope.onmessage = (event) => {
  const { id, markdown, sourceLines } = event.data;
  const processor = sourceLines ? markdownProcessorWithSourceLines : markdownProcessor;
  processor.process(markdown).then(
    (file) => scope.postMessage({ id, html: String(file) }),
    (error: unknown) => scope.postMessage({ id, error: error instanceof Error ? error.message : String(error) }),
  );
};
