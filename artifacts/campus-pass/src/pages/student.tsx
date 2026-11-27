import { Link } from 'wouter';
import { ArrowRight } from 'lucide-react';
import { Shell } from '@/components/shell';
import { PageHead, Panel, Skel, ErrorState, Empty, Eyebrow } from '@/components/kit';
import { TripCard } from '@/components/trip-card';
import { useDemo, useTrips, isFinal, jod, hhmm, dayDate, DAY_LABELS, apiError, usePageMeta } from '@/lib/campus';
import { cn } from '@/lib/utils';

export default function Student() {
  usePageMeta('Student home', 'Your upcoming Campus Pass requests, plan and simulated wallet.');
  const demo = useDemo();
  const trips = useTrips();
  const d = demo.data;
  const plan = d?.plans.at(-1);
  const inPlan = (trips.data ?? []).filter(t => t.plan_id === plan?.id);
  const next = (trips.data ?? []).filter(t => !isFinal(t.status) && (t.status === 'dispatched' || t.pickup_window_end >= (d?.clock_now ?? '')))
    .sort((a,b) => a.pickup_at.localeCompare(b.pickup_at) || Number(!!b.driver_id) - Number(!!a.driver_id) || Number(b.plan_id === plan?.id) - Number(a.plan_id === plan?.id))[0];
  const priced = inPlan.filter(t => d?.offers?.some(o => o.id === t.offer_id && !!o.proposed_driver_id));
  const first = d?.student.name.split(' ')[0];
  return (
    <Shell>
      <PageHead kicker="Student · demo persona" title={d ? <>Marhaba, {first}.</> : 'Loading…'}>
        {d && <div className="font-mono text-xs text-muted-foreground">{d.student.university}<br />{d.student.home}</div>}
      </PageHead>
      {d && next && <section className="mb-5"><h2 className="mb-2 text-xl font-bold">Your next ride</h2><TripCard trip={next} drivers={d.drivers} demo={d} /></section>}
      {demo.isError ? (
        <ErrorState message={apiError(demo.error)} onRetry={() => demo.refetch()} />
      ) : !d ? (
        <div className="grid gap-4 md:grid-cols-3"><Skel className="h-36" /><Skel className="h-36" /><Skel className="h-36" /></div>
      ) : (
        <div className="grid gap-4 md:grid-cols-[1.1fr_1fr]">
          <Panel className="rise bg-primary text-primary-foreground border-primary">
            <Eyebrow className="text-primary-foreground/70">Simulated wallet</Eyebrow>
            <div data-testid="text-wallet-available" className="mt-3 font-mono text-4xl font-semibold tabular-nums">{jod(d.wallet_available_fils ?? d.wallet_balance_fils)}</div>
            <div className="text-xs text-primary-foreground/70">available</div>
            <dl className="mt-3 grid grid-cols-3 gap-2 font-mono text-xs">
              <div><dt className="text-primary-foreground/60">Total</dt><dd data-testid="text-wallet-balance">{jod(d.wallet_balance_fils)}</dd></div>
              <div><dt className="text-primary-foreground/60">Held</dt><dd data-testid="text-wallet-held">{jod(d.wallet_held_fils ?? 0)}</dd></div>
              <div><dt className="text-primary-foreground/60">Liability</dt><dd data-testid="text-wallet-liability">{jod(d.unused_credit_liability_fils ?? 0)}</dd></div>
            </dl>
            <div className="mt-2 text-xs text-primary-foreground/70">Demo funds only. No real payments.</div>
          </Panel>
          <Panel className="rise" style={{ animationDelay: '60ms' }}>
            <Eyebrow>Active plan</Eyebrow>
            {plan ? (
              <>
                <div className="mt-2 text-xl font-bold">{plan.mode === 'flex' ? 'Campus Flex' : 'Campus Standard'}</div>
                <div className="mt-1 text-sm">{priced.length} of {inPlan.length} legs quoted · {jod(priced.reduce((sum, t) => sum + t.fare_fils, 0))} in quoted fares</div>
                <div className="mt-2 flex gap-1">
                  {DAY_LABELS.map((l, i) => (
                    <span key={l} className={cn('rounded px-1.5 py-0.5 font-mono text-[10px]', plan.service_days.includes(i) ? 'bg-foreground text-background' : 'bg-muted text-muted-foreground')}>{l[0]}</span>
                  ))}
                </div>
                <div className="mt-2 font-mono text-xs text-muted-foreground">{plan.pickup_time} → {plan.arrival_time} · {plan.return_time} → {plan.return_arrival_time}</div>
              </>
            ) : <div className="mt-2 text-sm text-muted-foreground">No plan saved yet.</div>}
            {plan && <p className="mt-3 text-xs text-muted-foreground">Proposal illustration · 10 rides at 4.000 JOD = 40.000 JOD, versus 10 at 5.000 JOD = 50.000 JOD. Current demo quotes appear above.</p>}
            <Link href="/plan" data-testid="link-edit-plan" className="mt-3 inline-flex items-center gap-1 text-sm font-semibold text-primary">{plan ? 'Change plan' : 'Build plan'} <ArrowRight className="h-3.5 w-3.5" /></Link>
          </Panel>

        </div>
      )}

      {d && (
        <details className="mt-4">
          <summary className="ops-summary">Wallet ledger and demo record</summary>
        <Panel className="rise">
          <Eyebrow>Wallet ledger</Eyebrow>
          {d.wallet_entries.length === 0 ? <div className="py-3 text-sm text-muted-foreground">No ledger entries yet.</div> : (
            <div className="mt-2 max-h-64 divide-y divide-border overflow-auto">
              {[...d.wallet_entries].reverse().map((w) => (
                <div key={w.id} data-testid={`row-ledger-${w.id}`} className="flex items-center justify-between gap-3 py-2 text-sm">
                  <span className="capitalize">{w.kind.replace(/_/g, ' ')}<span className="block font-mono text-[11px] text-muted-foreground normal-case">{dayDate(w.created_at)} {hhmm(w.created_at)}{w.trip_id ? ` · trip ${w.trip_id}` : ''}{w.held_delta_fils ? ` · hold ${w.held_delta_fils > 0 ? '+' : ''}${jod(w.held_delta_fils)}` : ''}</span></span>
                  <span className={cn('font-mono', w.amount_fils < 0 ? 'text-destructive' : 'text-secondary')}>{w.amount_fils > 0 ? '+' : ''}{jod(w.amount_fils)}</span>
                </div>
              ))}
            </div>
          )}
          <p className="mt-4 break-all text-xs text-muted-foreground">Snapshot v{d.snapshot_version} · {d.snapshot_id} · clock {hhmm(d.clock_now)} {d.timezone}</p>
        </Panel>
        </details>
      )}

      <div className="mb-4 mt-12 flex items-end justify-between">
        <h2 className="text-2xl font-extrabold">Your legs and offers</h2>
        <Link href="/trips" data-testid="link-all-trips" className="text-sm font-semibold text-primary">All trips</Link>
      </div>
      {trips.isError ? (
        <ErrorState message={apiError(trips.error)} onRetry={() => trips.refetch()} />
      ) : trips.isLoading ? (
        <div className="space-y-4"><Skel className="h-48" /><Skel className="h-48" /></div>
      ) : !trips.data?.length ? (
        <Empty title="No trip requests yet" body="Save a Sunday to Thursday plan and the outbound and return legs appear here with priced offers." action={<Link href="/plan" className="rounded-full bg-primary px-5 py-2.5 font-semibold text-primary-foreground">Build a plan</Link>} />
      ) : (
        <div className="space-y-4">
          {trips.data.filter(t => t.id !== next?.id).slice(-4).map((t, i) => <TripCard key={t.id} trip={t} drivers={d?.drivers ?? []} index={i} demo={d} />)}
        </div>
      )}
    </Shell>
  );
}
