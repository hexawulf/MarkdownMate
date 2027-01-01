import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { ExternalLink } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useEffect, useState } from 'react';
import { getPersistenceState } from '@/lib/backup';

interface AboutModalProps {
  open: boolean;
  onClose: () => void;
}

const APP_VERSION = '5.0.0';
const RELEASE_DATE = 'January 2027';

export function AboutModal({ open, onClose }: AboutModalProps) {
  const [persisted, setPersisted] = useState<boolean | null>(null);
  useEffect(() => {
    if (open) void getPersistenceState().then(setPersisted);
  }, [open]);

  const openLink = (url: string) => {
    window.open(url, '_blank', 'noopener,noreferrer');
  };

  return (
    <Dialog open={open} onOpenChange={onClose}>
      <DialogContent className="max-w-2xl max-h-[80vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="text-2xl font-bold flex items-center gap-2">
            MarkdownMate
            <span className="text-sm font-normal text-muted-foreground">v{APP_VERSION}</span>
          </DialogTitle>
          <DialogDescription className="text-base pt-2">
            A fast, single-user, local-first online Markdown editor with real-time preview.
            <span className="block text-xs pt-1">Released: {RELEASE_DATE}</span>
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-6 pt-4">
          {/* Overview */}
          <section>
            <h3 className="font-semibold mb-2">About</h3>
            <p className="text-sm text-muted-foreground leading-relaxed">
              MarkdownMate is designed for personal note-taking and writing without the complexity 
              of collaboration features. All documents are stored locally in your browser using IndexedDB. 
              No analytics and no tracking. Remote images referenced in your Markdown
              (<code>![](https://…)</code>) load from their own hosts over HTTPS.
            </p>
          </section>

          {/* Storage (MM-04) */}
          <section>
            <h3 className="font-semibold mb-2">Storage</h3>
            <p className="text-sm text-muted-foreground leading-relaxed">
              Documents are stored in this browser's IndexedDB. Persistent storage:{' '}
              <strong>
                {persisted === null ? 'unknown' : persisted ? 'granted' : 'best-effort (may be evicted)'}
              </strong>
              . Use <em>Export all</em> from the Export menu to download a <code>.zip</code> backup,
              and <em>Import</em> to restore it in any browser.
            </p>
          </section>

          {/* What's new */}
          <section>
            <h3 className="font-semibold mb-2">What&apos;s new in 5.0</h3>
            <ul className="text-sm text-muted-foreground space-y-1">
              <li>• <strong>Tags</strong> — tag documents, see them as chips and filter the list by a tag</li>
              <li>• <strong>Command palette</strong> — Ctrl/Cmd+K finds a document or runs a command</li>
              <li>• <strong>Settings</strong> — a real dialog, with line numbers and minimap, all remembered</li>
              <li>• <strong>Safer with big or strange files</strong> — the preview renders in the background and gives up after 4 seconds instead of freezing</li>
              <li>• <strong>No lost edits</strong> — restoring a backup and working in two tabs no longer overwrite documents</li>
              <li>• <strong>Security audit</strong> — every high, medium and low finding from a 14-layer audit is fixed</li>
              <li>• <strong>Same local-first promise</strong> — documents stay in this browser, schema unchanged</li>
            </ul>
          </section>

          {/* Links */}
          <section>
            <h3 className="font-semibold mb-3">Resources</h3>
            <div className="grid grid-cols-2 gap-2">
              <Button
                variant="outline"
                size="sm"
                className="justify-start"
                onClick={() => openLink('https://github.com/hexawulf/MarkdownMate#readme')}
              >
                <ExternalLink className="h-4 w-4 mr-2" />
                README
              </Button>
              <Button
                variant="outline"
                size="sm"
                className="justify-start"
                onClick={() => openLink('https://github.com/hexawulf/MarkdownMate/blob/main/CHANGELOG.md')}
              >
                <ExternalLink className="h-4 w-4 mr-2" />
                Changelog
              </Button>
              <Button
                variant="outline"
                size="sm"
                className="justify-start"
                onClick={() => openLink('https://github.com/hexawulf/MarkdownMate#keyboard-shortcuts')}
              >
                <ExternalLink className="h-4 w-4 mr-2" />
                Keyboard Shortcuts
              </Button>
              <Button
                variant="outline"
                size="sm"
                className="justify-start"
                onClick={() => openLink('https://github.com/hexawulf/MarkdownMate/security')}
              >
                <ExternalLink className="h-4 w-4 mr-2" />
                Security
              </Button>
            </div>
          </section>

          {/* Keyboard Shortcuts */}
          <section>
            <h3 className="font-semibold mb-3">Keyboard Shortcuts</h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-sm">
              <div className="flex justify-between items-center gap-2">
                <span className="text-muted-foreground">Save</span>
                <kbd className="px-2 py-1 text-xs bg-muted rounded">Ctrl+S</kbd>
              </div>
              <div className="flex justify-between items-center gap-2">
                <span className="text-muted-foreground">Export</span>
                <kbd className="px-2 py-1 text-xs bg-muted rounded">Ctrl+E</kbd>
              </div>
              <div className="flex justify-between items-center gap-2">
                <span className="text-muted-foreground">Help</span>
                <kbd className="px-2 py-1 text-xs bg-muted rounded">Ctrl+/</kbd>
              </div>
              <div className="flex justify-between items-center gap-2">
                <span className="text-muted-foreground">Command palette</span>
                <kbd className="px-2 py-1 text-xs bg-muted rounded">Ctrl+K</kbd>
              </div>
            </div>
          </section>

          {/* Privacy */}
          <section>
            <h3 className="font-semibold mb-2">Hosting & Privacy</h3>
            <p className="text-sm text-muted-foreground leading-relaxed">
              Self-hosted on a Raspberry Pi. All document processing happens locally in your browser.
              No analytics and no data collection. The only outbound requests are remote images
              you reference in your Markdown, which load over HTTPS from their hosts.
            </p>
          </section>

          {/* Credits */}
          <section>
            <h3 className="font-semibold mb-2">Built With</h3>
            <ul className="text-sm text-muted-foreground space-y-1">
              <li>• <strong>Monaco Editor</strong> — Code editor from VS Code</li>
              <li>• <strong>Remark/Rehype</strong> — Markdown processing pipeline</li>
              <li>• <strong>Prism.js</strong> — Syntax highlighting</li>
              <li>• <strong>React & Vite</strong> — UI framework and build tool</li>
              <li>• <strong>Tailwind CSS</strong> — Styling</li>
            </ul>
          </section>

          {/* Developer */}
          <section>
            <h3 className="font-semibold mb-2">Developer</h3>
            <p className="text-sm text-muted-foreground leading-relaxed">
              Erling Wulf Weinreich (0xWulf) ·{' '}
              <a
                href="mailto:dev@0xwulf.dev"
                className="underline hover:text-foreground"
              >
                dev@0xwulf.dev
              </a>
            </p>
          </section>

          {/* Footer */}
          <section className="pt-4 border-t text-center">
            <p className="text-sm text-muted-foreground">
              © 0xWulf — MarkdownMate v{APP_VERSION}
            </p>
            <Button
              variant="link"
              size="sm"
              className="text-xs"
              onClick={() => openLink('https://github.com/hexawulf/MarkdownMate')}
            >
              View on GitHub
            </Button>
          </section>
        </div>
      </DialogContent>
    </Dialog>
  );
}
