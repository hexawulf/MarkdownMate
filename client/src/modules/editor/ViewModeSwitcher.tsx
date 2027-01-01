import { Code, Columns, Eye } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import type { ViewMode } from './SplitView';

const MODES: { mode: ViewMode; label: string; Icon: typeof Code }[] = [
  { mode: 'editor', label: 'Editor', Icon: Code },
  { mode: 'split', label: 'Split', Icon: Columns },
  { mode: 'preview', label: 'Preview', Icon: Eye },
];

interface ViewModeSwitcherProps {
  viewMode: ViewMode;
  onChange: (mode: ViewMode) => void;
  /** Icons only (the phone layout); the label stays the accessible name. */
  compact?: boolean;
  className?: string;
}

/** Editor / Split / Preview segmented control. */
export function ViewModeSwitcher({ viewMode, onChange, compact = false, className }: ViewModeSwitcherProps) {
  return (
    <div
      role="group"
      aria-label="View mode"
      className={cn('inline-flex gap-1 rounded-md bg-muted/60 p-0.5 border border-border/50', className)}
    >
      {MODES.map(({ mode, label, Icon }) => {
        const active = viewMode === mode;
        return (
          <Button
            key={mode}
            variant="ghost"
            size="sm"
            aria-pressed={active}
            aria-label={compact ? label : undefined}
            title={compact ? label : undefined}
            onClick={() => onChange(mode)}
            className={cn(
              compact ? 'h-7 w-8 p-0' : 'h-7 px-2.5 gap-1.5 text-xs sm:text-sm',
              active
                ? 'bg-background text-foreground shadow-xs ring-1 ring-border/70 hover:bg-background hover:text-foreground'
                : 'text-muted-foreground hover:text-foreground',
            )}
          >
            <Icon className="h-3.5 w-3.5" aria-hidden="true" />
            {!compact && label}
          </Button>
        );
      })}
    </div>
  );
}
