import { type ReactNode } from 'react';
import { AlertTriangle, RotateCw } from 'lucide-react';
import { cn } from '@/lib/utils';
import { statusInfo } from '@/lib/campus';

export function Eyebrow({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cn('font-mono text-[11px] uppercase tracking-[0.18em] text-muted-foreground', className)}>{children}</div>;
}

export function PageHead({ kicker, title, children }: { kicker: string; title: ReactNode; children?: ReactNode }) {
  return (
    <header className="rise mb-8 flex flex-col gap-4 md:flex-row md:items-end md:justify-between">
      <div>
        <Eyebrow className="text-primary">{kicker}</Eyebrow>
        <h1 className="mt-2 text-3xl font-extrabold leading-tight tracking-tight md:text-4xl">{title}</h1>
      </div>
      {children}
    </header>
  );
}

export function Panel({ children, className, ...rest }: { children: ReactNode; className?: string } & React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div {...rest} className={cn('rounded-2xl border border-card-border bg-card p-5 shadow-[0_1px_0_hsl(var(--border)),0_12px_30px_-22px_hsl(200_45%_13%/0.35)]', className)}>
      {children}
    </div>
  );
}

export function StatusPill({ status }: { status: string }) {
  const i = statusInfo(status);
  const tone = {
    wait: 'bg-accent/30 text-foreground border-accent',
    ok: 'bg-secondary/15 text-secondary border-secondary/40',
    done: 'bg-muted text-muted-foreground border-border',
    bad: 'bg-destructive/10 text-destructive border-destructive/30',
  }[i.tone as 'wait'];
  return (
    <span data-testid={`status-${status}`} className={cn('inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 font-mono text-[11px] uppercase tracking-wider', tone)}>
      <span className={'h-1.5 w-1.5 rounded-full bg-current'} />
      {i.label}
    </span>
  );
}

export function ErrorState({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <Panel className="flex flex-col items-start gap-3 border-destructive/30 bg-destructive/5">
      <div className="flex items-center gap-2 font-semibold text-destructive">
        <AlertTriangle className="h-4 w-4" /> Could not load this view
      </div>
      <p className="font-mono text-xs text-muted-foreground">{message}</p>
      <button data-testid="button-retry" onClick={onRetry} className="inline-flex items-center gap-2 min-h-11 rounded-full bg-foreground px-4 py-2 text-sm text-background transition-transform active:scale-95">
        <RotateCw className="h-3.5 w-3.5" /> Retry
      </button>
    </Panel>
  );
}

export function Skel({ className }: { className?: string }) {
  return <div className={cn('animate-pulse rounded-xl bg-muted', className)} />;
}

export function Empty({ title, body, action }: { title: string; body: string; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-center rounded-2xl border border-dashed border-input px-6 py-12 text-center">
      <svg width="88" height="28" viewBox="0 0 88 28" className="mb-4 text-muted-foreground" aria-hidden>
        <circle cx="8" cy="14" r="5" fill="none" stroke="currentColor" strokeWidth="2" />
        <path d="M16 14h56" stroke="currentColor" strokeWidth="2" strokeDasharray="4 5" />
        <rect x="74" y="7" width="12" height="14" rx="2" fill="hsl(var(--primary))" />
      </svg>
      <div className="text-lg font-semibold">{title}</div>
      <p className="mt-1 max-w-sm text-sm text-muted-foreground">{body}</p>
      {action && <div className="mt-5">{action}</div>}
    </div>
  );
}
