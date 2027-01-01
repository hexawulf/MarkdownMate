import { useId, useState } from 'react';
import { Plus, X } from 'lucide-react';
import { Button } from './ui/button';
import { Input } from './ui/input';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from './ui/dialog';
import { MAX_TAG_LENGTH, MAX_TAGS, normalizeTags, parseTagInput } from '@/lib/tags';

interface TagEditorDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  documentTitle: string;
  tags: string[];
  /** Every tag used by any document, offered as one-click suggestions. */
  knownTags: string[];
  onSave: (tags: string[]) => void;
}

/**
 * Add and remove a document's tags. Comma or Enter adds what was typed.
 * The parent remounts it per document (`key`), so the draft starts from that
 * document's tags.
 */
export function TagEditorDialog({ open, onOpenChange, documentTitle, tags, knownTags, onSave }: TagEditorDialogProps) {
  const [draft, setDraft] = useState<string[]>(tags);
  const [input, setInput] = useState('');
  const inputId = useId();

  const add = (raw: string) => {
    const next = normalizeTags([...draft, ...parseTagInput(raw)]);
    setDraft(next);
    setInput('');
  };
  const remove = (tag: string) => setDraft(draft.filter((t) => t !== tag));

  const lower = new Set(draft.map((t) => t.toLowerCase()));
  const suggestions = knownTags.filter((t) => !lower.has(t.toLowerCase())).slice(0, 12);
  const full = draft.length >= MAX_TAGS;

  const save = () => {
    // Keep what is still in the input box, as a user would expect.
    onSave(normalizeTags([...draft, ...parseTagInput(input)]));
    onOpenChange(false);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>Tags</DialogTitle>
          <DialogDescription className="truncate">{documentTitle}</DialogDescription>
        </DialogHeader>

        <div className="space-y-3">
          <ul aria-label="Current tags" className="flex min-h-8 flex-wrap gap-1.5">
            {draft.length === 0 && <li className="text-sm text-muted-foreground">No tags yet.</li>}
            {draft.map((tag) => (
              <li
                key={tag}
                className="inline-flex items-center gap-1 rounded-full border bg-muted px-2.5 py-0.5 text-xs font-medium"
              >
                {tag}
                <button
                  type="button"
                  onClick={() => remove(tag)}
                  aria-label={`Remove tag ${tag}`}
                  className="rounded-full p-0.5 text-muted-foreground hover:bg-background hover:text-foreground focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <X className="h-3 w-3" aria-hidden="true" />
                </button>
              </li>
            ))}
          </ul>

          <form
            className="flex gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              add(input);
            }}
          >
            <label htmlFor={inputId} className="sr-only">
              New tag
            </label>
            <Input
              id={inputId}
              value={input}
              maxLength={MAX_TAG_LENGTH * 4}
              disabled={full}
              placeholder={full ? `Up to ${MAX_TAGS} tags` : 'Add a tag, e.g. work'}
              onChange={(e) => {
                const value = e.target.value;
                // A comma finishes a tag, like Enter.
                if (value.includes(',')) add(value);
                else setInput(value);
              }}
              autoFocus
            />
            <Button type="submit" variant="outline" disabled={full || !input.trim()} aria-label="Add tag">
              <Plus className="h-4 w-4" aria-hidden="true" />
            </Button>
          </form>

          {suggestions.length > 0 && !full && (
            <div className="space-y-1">
              <p className="text-xs text-muted-foreground">Used elsewhere</p>
              <div className="flex flex-wrap gap-1.5">
                {suggestions.map((tag) => (
                  <Button
                    key={tag}
                    type="button"
                    variant="outline"
                    size="sm"
                    className="h-6 rounded-full px-2.5 text-xs"
                    onClick={() => add(tag)}
                    aria-label={`Add tag ${tag}`}
                  >
                    {tag}
                  </Button>
                ))}
              </div>
            </div>
          )}
        </div>

        <DialogFooter>
          <Button type="button" variant="ghost" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button type="button" onClick={save}>
            Save tags
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
