import { useId, type ReactNode } from 'react';
import { Minus, Moon, Plus, Sun } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Switch } from '@/components/ui/switch';
import { cn } from '@/lib/utils';
import { FONT_SIZE_MAX, FONT_SIZE_MIN, type EditorSettings } from '@/lib/settings';

interface SettingsDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  settings: EditorSettings;
  onChange: <K extends keyof EditorSettings>(key: K, value: EditorSettings[K]) => void;
  onReset: () => void;
  theme: 'light' | 'dark';
  onThemeChange: (theme: 'light' | 'dark') => void;
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="space-y-1">
      <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">{title}</h3>
      <div className="divide-y divide-border rounded-md border">{children}</div>
    </section>
  );
}

function ToggleRow({
  label,
  hint,
  checked,
  onChange,
  className,
}: {
  label: string;
  hint?: string;
  checked: boolean;
  onChange: (value: boolean) => void;
  className?: string;
}) {
  const id = useId();
  return (
    <div className={cn('flex items-center justify-between gap-4 px-3 py-2.5', className)}>
      <label htmlFor={id} className="min-w-0 cursor-pointer">
        <span className="block text-sm font-medium">{label}</span>
        {hint && <span className="block text-xs text-muted-foreground">{hint}</span>}
      </label>
      <Switch id={id} checked={checked} onCheckedChange={onChange} />
    </div>
  );
}

/** Editor and appearance settings, remembered per browser (lib/settings.ts). */
export function SettingsDialog({
  open,
  onOpenChange,
  settings,
  onChange,
  onReset,
  theme,
  onThemeChange,
}: SettingsDialogProps) {
  const sizeId = useId();
  const setSize = (size: number) => onChange('fontSize', Math.min(FONT_SIZE_MAX, Math.max(FONT_SIZE_MIN, size)));

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>Settings</DialogTitle>
          <DialogDescription>Saved in this browser.</DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          <Section title="Appearance">
            <div className="flex items-center justify-between gap-4 px-3 py-2.5">
              <span className="text-sm font-medium" id={`${sizeId}-theme`}>
                Theme
              </span>
              <div role="radiogroup" aria-labelledby={`${sizeId}-theme`} className="inline-flex gap-1 rounded-md border p-0.5">
                {(['light', 'dark'] as const).map((t) => (
                  <Button
                    key={t}
                    type="button"
                    role="radio"
                    aria-checked={theme === t}
                    variant="ghost"
                    size="sm"
                    onClick={() => onThemeChange(t)}
                    className={cn('h-7 gap-1.5 px-2.5', theme === t ? 'bg-accent text-accent-foreground' : 'text-muted-foreground')}
                  >
                    {t === 'light' ? <Sun className="h-3.5 w-3.5" aria-hidden="true" /> : <Moon className="h-3.5 w-3.5" aria-hidden="true" />}
                    {t === 'light' ? 'Light' : 'Dark'}
                  </Button>
                ))}
              </div>
            </div>
            <div className="flex items-center justify-between gap-4 px-3 py-2.5">
              <label htmlFor={sizeId} className="text-sm font-medium whitespace-nowrap">
                Font size
              </label>
              <div className="flex items-center gap-1.5 sm:gap-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="h-7 w-7 p-0"
                  aria-label="Smaller font"
                  onClick={() => setSize(settings.fontSize - 1)}
                  disabled={settings.fontSize <= FONT_SIZE_MIN}
                >
                  <Minus className="h-3.5 w-3.5" aria-hidden="true" />
                </Button>
                <input
                  id={sizeId}
                  type="range"
                  min={FONT_SIZE_MIN}
                  max={FONT_SIZE_MAX}
                  value={settings.fontSize}
                  onChange={(e) => setSize(Number(e.target.value))}
                  className="w-16 sm:w-24 accent-primary"
                />
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="h-7 w-7 p-0"
                  aria-label="Larger font"
                  onClick={() => setSize(settings.fontSize + 1)}
                  disabled={settings.fontSize >= FONT_SIZE_MAX}
                >
                  <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                </Button>
                <output htmlFor={sizeId} className="w-10 text-right text-sm tabular-nums">
                  {settings.fontSize}px
                </output>
              </div>
            </div>
          </Section>

          <Section title="Editor">
            <ToggleRow label="Word wrap" checked={settings.wordWrap} onChange={(v) => onChange('wordWrap', v)} />
            <ToggleRow label="Line numbers" checked={settings.lineNumbers} onChange={(v) => onChange('lineNumbers', v)} />
            <ToggleRow
              label="Minimap"
              hint="Overview of the document at the editor's right edge"
              checked={settings.minimap}
              onChange={(v) => onChange('minimap', v)}
            />
            {/* Split view is a desktop layout, so sync scroll is hidden below md. */}
            <ToggleRow
              label="Sync scroll"
              hint="Editor and preview scroll together in Split view"
              checked={settings.syncScroll}
              onChange={(v) => onChange('syncScroll', v)}
              className="hidden md:flex"
            />
          </Section>
        </div>

        <DialogFooter>
          <Button type="button" variant="ghost" onClick={onReset}>
            Reset to defaults
          </Button>
          <Button type="button" onClick={() => onOpenChange(false)}>
            Done
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
