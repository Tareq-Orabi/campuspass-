import { type ReactNode } from 'react';
import { Link, useLocation } from 'wouter';
import { cn } from '@/lib/utils';
import { useIsMobile } from '@/hooks/use-mobile';
import { useDemo, useHealth, hhmm, dayDate } from '@/lib/campus';

const ROLES = [
  { href: '/student', label: 'Student', match: ['/student', '/plan', '/trips', '/student/plan', '/student/trips'] },
  { href: '/driver', label: 'Driver', match: ['/driver'] },
  { href: '/operations', label: 'Operations', match: ['/operations'] },
];
const STUDENT_TABS = [
  { href: '/student', label: 'Today' },
  { href: '/plan', label: 'Plan' },
  { href: '/trips', label: 'Trips' },
];

export function Brand() {
  return (
    <Link href="/" data-testid="link-home" className="flex items-center gap-2">
      <span className="grid h-8 w-8 place-items-center rounded-lg bg-primary font-mono text-xs font-bold text-primary-foreground">CP</span>
      <span className="leading-none">
        <span className="block text-[15px] font-extrabold tracking-tight">Jeeny Campus Pass</span>
        <span className="block font-mono text-[10px] uppercase tracking-[0.16em] text-muted-foreground">Hackathon prototype</span>
      </span>
    </Link>
  );
}

export function Shell({ children }: { children: ReactNode }) {
  const [loc] = useLocation();
  const mobile = useIsMobile();
  const demo = useDemo();
  const health = useHealth();
  const isStudent = ROLES[0].match.includes(loc);
  const ok = health.data?.status === 'ok' || health.data?.status === 'healthy';
  return (
    <div className="grain min-h-[100dvh]">
      <div className="bg-foreground py-1.5 text-center font-mono text-[10px] uppercase tracking-[0.2em] text-background/80">
        Simulated demo · people, trips, wallet and notifications are not real · not an official university service
      </div>
      <header className="sticky top-0 z-40 border-b border-border bg-background/85 backdrop-blur">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-4 py-3">
          <Brand />
          {!mobile && <div className="flex items-center gap-2">
            <span className="font-mono text-[10px] uppercase tracking-widest text-muted-foreground">Demo role</span>
            <nav className="flex rounded-full border border-border bg-muted p-1" aria-label="Demo role switcher">
              {ROLES.map((r) => {
                const active = r.match.includes(loc);
                return (
                  <Link key={r.href} href={r.href} data-testid={`link-role-${r.label.toLowerCase()}`}
                    aria-current={active ? 'page' : undefined}
                    className={cn('rounded-full px-3 py-2 text-sm font-semibold transition-colors', active ? 'bg-foreground text-background' : 'text-muted-foreground hover:text-foreground')}>
                    {r.label}
                  </Link>
                );
              })}
            </nav>
          </div>}
          <div className="flex items-center gap-3 font-mono text-xs" data-testid="text-demo-clock">
            <span className={cn('h-2 w-2 rounded-full', health.isError ? 'bg-destructive' : ok ? 'bg-secondary' : 'bg-accent')} title={health.data ? `API ${health.data.status}, DB ${health.data.database}` : 'Checking API'} />
            {demo.data ? (
              <span>Demo clock <b className="text-sm">{hhmm(demo.data.clock_now)}</b> <span className="text-muted-foreground">{dayDate(demo.data.clock_now)}</span></span>
            ) : (
              <span className="text-muted-foreground">clock …</span>
            )}
          </div>
        </div>
        {isStudent && !mobile && (
          <div className="mx-auto flex max-w-6xl gap-6 px-4">
            {STUDENT_TABS.map((t) => (
              <Link key={t.href} href={t.href} data-testid={`link-tab-${t.label.toLowerCase()}`}
                aria-current={loc === t.href || loc === `/student${t.href}` ? 'page' : undefined}
                className={cn('relative pb-2.5 text-sm font-semibold transition-colors', loc === t.href || loc === `/student${t.href}` ? 'text-foreground' : 'text-muted-foreground hover:text-foreground')}>
                {t.label}
                {loc === t.href && <span className="absolute inset-x-0 -bottom-px h-[3px] rounded-full bg-primary" />}
              </Link>
            ))}
          </div>
        )}
      </header>
      <main className="mx-auto max-w-6xl px-4 pb-28 pt-8 md:py-10">{children}</main>
      {mobile && <nav aria-label="Demo navigation" className="mobile-nav fixed inset-x-0 bottom-0 z-50 grid grid-cols-5 border-t border-border bg-card/95 px-2 pt-2 shadow-lg backdrop-blur">
        {[
          { href: '/student', label: 'Today', test: 'link-role-student', active: loc === '/student' },
          { href: '/student/plan', label: 'Plan', test: 'link-tab-plan', active: loc === '/plan' || loc === '/student/plan' },
          { href: '/student/trips', label: 'Trips', test: 'link-tab-trips', active: loc === '/trips' || loc === '/student/trips' },
          { href: '/driver', label: 'Driver', test: 'link-role-driver', active: loc === '/driver' },
          { href: '/operations', label: 'Ops', test: 'link-role-operations', active: loc === '/operations' },
        ].map(item => <Link key={item.href} href={item.href} data-testid={item.test} aria-current={item.active ? 'page' : undefined}
          className={cn('grid min-h-11 place-items-center rounded-lg px-1 text-xs font-semibold', item.active ? 'bg-primary text-primary-foreground' : 'text-muted-foreground')}>{item.label}</Link>)}
      </nav>}
    </div>
  );
}
