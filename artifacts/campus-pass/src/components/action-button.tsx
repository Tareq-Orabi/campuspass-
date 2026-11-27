import { Loader2 } from 'lucide-react';
import { cn } from '@/lib/utils';

export function Btn({ onClick, disabled, busy, children, tone = 'primary', testId, title }: { onClick: () => void; disabled?: boolean; busy?: boolean; children: React.ReactNode; tone?: 'primary' | 'secondary' | 'ghost' | 'danger'; testId: string; title?: string }) {
  const cls = { primary: 'bg-primary text-primary-foreground', secondary: 'bg-secondary text-secondary-foreground', ghost: 'border border-input bg-background text-foreground', danger: 'border border-destructive/40 text-destructive bg-destructive/5' }[tone];
  return (
    <button data-testid={testId} title={title} disabled={disabled || busy} onClick={onClick}
      className={cn('inline-flex min-h-11 items-center justify-center gap-1.5 rounded-full px-4 py-2 text-sm font-semibold transition-transform active:scale-95 disabled:cursor-not-allowed disabled:opacity-40', cls)}>
      {busy && <Loader2 className="h-3.5 w-3.5 animate-spin" />}{children}
    </button>
  );
}

