import { forwardRef, useEffect, useRef, useState } from 'react';
import { renderMarkdown, RenderSupersededError, RenderTimeoutError } from '@/lib/renderMarkdown';
import 'katex/dist/katex.min.css';
import 'prismjs/themes/prism-tomorrow.css';

interface PreviewPaneProps {
  markdown: string;
  className?: string;
}

// Rendering runs the whole unified + KaTeX + Prism pipeline (in a worker with a
// time budget, INJECTION-001), so wait for a short pause in typing instead of
// rendering on every keystroke.
const RENDER_DEBOUNCE_MS = 150;

// forwardRef exposes the scroll container (the outer div) so SplitView can wire
// it into the sync-scroll hook.
export const PreviewPane = forwardRef<HTMLDivElement, PreviewPaneProps>(function PreviewPane(
  { markdown, className = '' },
  ref,
) {
  const [html, setHtml] = useState<string | null>(null);
  const [tooSlow, setTooSlow] = useState(false);
  const hasRendered = useRef(false);

  useEffect(() => {
    let cancelled = false;

    const render = async () => {
      let result: string;
      let slow = false;
      try {
        // Ask for source-line anchors so sync scroll can map lines to offsets.
        result = await renderMarkdown(markdown, { sourceLines: true });
      } catch (error) {
        // A newer render replaced this one: keep what is on screen.
        if (error instanceof RenderSupersededError) return;
        if (error instanceof RenderTimeoutError) {
          slow = true;
          result = '';
        } else {
          console.error('Error rendering markdown:', error);
          result = '<p style="color: rgb(var(--destructive))">Error rendering markdown</p>';
        }
      }
      if (!cancelled) {
        hasRendered.current = true;
        setTooSlow(slow);
        setHtml(result);
      }
    };

    // The first render (opening the app or the preview) should not wait.
    const timer = setTimeout(render, hasRendered.current ? RENDER_DEBOUNCE_MS : 0);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [markdown]);

  return (
    <div ref={ref} className={`h-full w-full overflow-y-auto bg-background print:h-auto print:overflow-visible ${className}`}>
      <div className="max-w-4xl mx-auto p-4 sm:p-6 md:p-8 print:max-w-none print:p-0">
        {tooSlow && (
          <div role="status" className="rounded-md border border-border bg-muted/40 p-4 text-sm text-muted-foreground">
            <p className="font-medium text-foreground">This document is too complex to preview.</p>
            <p>Rendering took too long and was stopped, so the editor stays usable. Edit the text to try again.</p>
          </div>
        )}
        {html === null && (
          <div className="flex items-center justify-center py-8">
            <div className="animate-spin h-6 w-6 border-2 border-primary border-t-transparent rounded-full" />
          </div>
        )}
        <div
          className="prose dark:prose-invert max-w-none break-words
                     prose-headings:scroll-mt-20
                     prose-code:before:content-none prose-code:after:content-none
                     prose-img:rounded-lg prose-img:shadow-md"
          dangerouslySetInnerHTML={{ __html: html ?? '' }}
        />
      </div>
    </div>
  );
});
