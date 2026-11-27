import { Fragment, useEffect, useState } from 'react';
import { Loader2 } from 'lucide-react';
import { useUpdateClock, useResetDemo, useAdvanceCheckpoint, type ClockCheckpointCheckpoint, type PriceBreakdown, type Trip } from '@workspace/api-client-react';
import { Shell } from '@/components/shell';
import { PageHead, Panel, Skel, ErrorState, Eyebrow, StatusPill, Empty } from '@/components/kit';
import { Btn } from '@/components/action-button';
import { OperationsComparison } from '@/components/operations-comparison';
import { AssignmentExperiment } from '@/components/assignment-experiment';
import { useDemo, useHealth, usePricing, useInvalidateAll, useTripAction, apiError, fullStamp, toLocalInput, fromLocalInput, shiftIso, jod, hhmm, stamp, isFinal, currentOffer, usePageMeta, ACTION_LABEL } from '@/lib/campus';
import { useToast } from '@/hooks/use-toast';
import { cn } from '@/lib/utils';

const CHECKPOINTS: { k: ClockCheckpointCheckpoint; label: string; at: (t: Trip) => string | undefined }[] = [
  { k: 'evening', label: 'Evening', at: (t) => t.evening_opens_at },
  { k: 'final', label: 'Final', at: (t) => t.final_opens_at },
  { k: 'dispatch', label: 'Dispatch', at: (t) => t.dispatch_at },
  { k: 'completion', label: 'Completion', at: (t) => t.completion_at },
  { k: 'replacement_cutoff', label: 'Repl. cutoff', at: (t) => t.final_deadline ? new Date(new Date(t.final_deadline).getTime() + 1000).toISOString() : undefined },
];

export default function Operations() {
  usePageMeta('Operations', 'Simulated lifecycle, demo clock checkpoints, event log, finance ledger and pricing fixture.');
  const demo = useDemo();
  const health = useHealth();
  const pricing = usePricing();
  const invalidate = useInvalidateAll();
  const { toast } = useToast();
  const [showLab, setShowLab] = useState(false);
  const clock = useUpdateClock();
  const reset = useResetDemo();
  const cp = useAdvanceCheckpoint();
  const { run, busy } = useTripAction();
  const [local, setLocal] = useState('');
  const [confirm, setConfirm] = useState('');
  const [reasons, setReasons] = useState<Record<string, string>>({});
  const [err, setErr] = useState<string | null>(null);
  const d = demo.data;
  useEffect(() => { if (d) setLocal(toLocalInput(d.clock_now)); }, [d?.clock_now]); // eslint-disable-line react-hooks/exhaustive-deps

  const ok = (title: string) => (s: { clock_now: string }) => { setErr(null); invalidate(); toast({ title, description: `Simulated ${fullStamp(s.clock_now)}` }); };
  const fail = (e: unknown) => { const m = apiError(e); setErr(m); toast({ variant: 'destructive', title: 'Server refused', description: m }); };
  const setClock = (now: string) => clock.mutate({ data: { now } }, { onSuccess: ok('Demo clock moved forward'), onError: fail });
  const jump = (trip_id: string, checkpoint: ClockCheckpointCheckpoint) => cp.mutate({ data: { trip_id, checkpoint } }, { onSuccess: ok(`Clock at ${checkpoint.replace('_', ' ')} for ${trip_id}`), onError: fail });
  const doReset = () => reset.mutate({ data: { confirm: 'RESET_DEMO' } }, { onSuccess: (s) => { setConfirm(''); ok('Demo reset')(s); }, onError: fail });
  const localBack = d && local ? new Date(fromLocalInput(local)).getTime() <= new Date(d.clock_now).getTime() : true;

  const trips = [...(d?.trips ?? [])].sort((a, b) => a.pickup_at.localeCompare(b.pickup_at));
  const events = [...(d?.events ?? [])].sort((a, b) => b.simulated_at.localeCompare(a.simulated_at));
  const dn = (id?: string | null) => d?.drivers.find((x) => x.id === id)?.name ?? id ?? '--';
  const s = d?.settings;

  return (
    <Shell>
      <PageHead kicker="Operations · simulated" title="Operations" />
      <div className="mb-5"><OperationsComparison /></div>
      <details><summary className="ops-summary">Student demo controls, trips and wallet</summary>
      {demo.isError ? <ErrorState message={apiError(demo.error)} onRetry={() => demo.refetch()} /> : !d ? (
        <div className="grid gap-4 md:grid-cols-2"><Skel className="h-64" /><Skel className="h-64" /><Skel className="h-96 md:col-span-2" /></div>
      ) : (
        <div className="space-y-5">
          <div className="grid gap-5 lg:grid-cols-[1.4fr_1fr]">
            <Panel className="rise bg-foreground text-background border-foreground">
              <Eyebrow className="text-background/60">Simulated demo clock · {d.timezone} · forward only</Eyebrow>
              <div data-testid="text-clock" className="mt-3 font-mono text-6xl font-semibold tabular-nums md:text-7xl">{hhmm(d.clock_now)}</div>
              <div className="mt-1 text-background/70">{fullStamp(d.clock_now)}</div>
              <div className="mt-6 flex flex-wrap gap-2">
                {([[15, '+15m'], [60, '+1h'], [240, '+4h'], [1440, '+1 day']] as const).map(([m, l]) => (
                  <button key={l} data-testid={`button-clock-${m}`} disabled={clock.isPending} onClick={() => setClock(shiftIso(d.clock_now, m))}
                    className="rounded-full border border-background/25 px-3 py-1.5 font-mono text-sm transition-all hover:bg-background/10 active:scale-95 disabled:opacity-50">{l}</button>
                ))}
              </div>
              <div className="mt-5 flex flex-col gap-2 sm:flex-row">
                <input data-testid="input-clock" type="datetime-local" value={local} min={toLocalInput(d.clock_now)} onChange={(e) => setLocal(e.target.value)}
                  className="flex-1 rounded-xl border border-background/25 bg-transparent px-3 py-2 font-mono text-background [color-scheme:dark]" />
                <button data-testid="button-set-clock" disabled={clock.isPending || !local || localBack} onClick={() => setClock(fromLocalInput(local))}
                  className="inline-flex items-center justify-center gap-2 rounded-xl bg-background px-4 py-2 font-semibold text-foreground active:scale-95 disabled:opacity-50">
                  {clock.isPending && <Loader2 className="h-4 w-4 animate-spin" />}Move forward
                </button>
              </div>
              <p className="mt-3 text-xs text-background/60">The clock never moves backwards. The scoped reset below is the only way to rewind.</p>
              {err && <div data-testid="text-ops-error" className="mt-4 rounded-lg bg-destructive/30 p-2 text-sm">{err}</div>}
            </Panel>
            <div className="space-y-5">
              <Panel className="rise">
                <Eyebrow>System</Eyebrow>
                <dl className="mt-3 grid grid-cols-2 gap-y-1.5 font-mono text-sm">
                  <dt className="text-muted-foreground">API</dt><dd>{health.data?.status ?? (health.isError ? 'unreachable' : '...')}</dd>
                  <dt className="text-muted-foreground">Database</dt><dd>{health.data?.database ?? '...'}</dd>
                  <dt className="text-muted-foreground">Simulated</dt><dd>{String(d.simulated)}</dd>
                  <dt className="text-muted-foreground">Snapshot</dt><dd>v{d.snapshot_version}</dd>
                  <dt className="text-muted-foreground">Settings</dt><dd>v{d.settings_version}</dd>
                  <dt className="text-muted-foreground">Travel matrix</dt><dd>v{d.travel_matrix_version}</dd>
                </dl>
              </Panel>
              <Panel className="rise border-destructive/30">
                <Eyebrow className="text-destructive">Scoped demo reset</Eyebrow>
                <p className="mt-2 text-sm text-muted-foreground">Restores only demo data: student, 60.000 JOD wallet, drivers, plan, trips, offers, ledger and clock. Saved demo bookings, events and financial history will be lost. Other data is untouched. Type RESET_DEMO to confirm.</p>
                <div className="mt-3 flex gap-2">
                  <input data-testid="input-reset-confirm" value={confirm} onChange={(e) => setConfirm(e.target.value)} placeholder="RESET_DEMO" className="min-w-0 flex-1 rounded-xl border border-input bg-background px-3 py-2 font-mono text-sm" />
                  <button data-testid="button-reset" disabled={confirm !== 'RESET_DEMO' || reset.isPending} onClick={doReset}
                    className="inline-flex items-center gap-2 rounded-xl bg-destructive px-4 py-2 font-semibold text-destructive-foreground active:scale-95 disabled:opacity-40">
                    {reset.isPending && <Loader2 className="h-4 w-4 animate-spin" />}Reset
                  </button>
                </div>
              </Panel>
            </div>
          </div>

          <Panel className="rise">
            <div className="flex items-end justify-between"><Eyebrow>Trip lifecycle · {trips.length} legs</Eyebrow><span className="font-mono text-[11px] text-muted-foreground">checkpoint buttons jump the clock forward only</span></div>
            {trips.length === 0 ? <div className="mt-3"><Empty title="No legs" body="Save a plan as the student to create legs." /></div> : (
              <div className="mt-3 space-y-3">{trips.map((t) => {
                const done = isFinal(t.status);
                const off = currentOffer(t, d.offers);
                const ready = off?.student_accepted_at && off?.driver_accepted_at && !t.driver_id;
                return (
                  <div key={t.id} data-testid={`row-ops-trip-${t.id}`} className="rounded-xl border border-border p-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="text-sm"><b className="font-mono text-lg">{hhmm(t.pickup_at)}</b> <span className="text-muted-foreground">{t.direction} · {t.service_day}</span>
                        <span className="block font-mono text-[11px] text-muted-foreground">{t.id} · driver {dn(t.driver_id)}{t.withdrawn_driver_ids?.length ? ` · withdrawn: ${t.withdrawn_driver_ids.map(dn).join(', ')}` : ''}</span></div>
                      <StatusPill status={t.status} />
                    </div>
                    <div className="mt-3 grid gap-2 font-mono text-[11px] sm:grid-cols-2 lg:grid-cols-4">
                      <Check label="Evening (student)" win={`${stamp(t.evening_opens_at)} to ${stamp(t.evening_deadline)}`} at={t.evening_confirmed_at} />
                      <Check label="Final response" win={`${stamp(t.final_opens_at)} to ${stamp(t.final_deadline)}`} at={t.final_confirmed_at} />
                      <Check label="Dispatch" win={`${stamp(t.dispatch_at)} to ${stamp(t.dispatch_deadline)}`} at={t.dispatched_at} />
                      <Check label="Completion" win={`from ${stamp(t.completion_at)}`} at={t.completed_at ?? t.cancelled_at} alt={t.cancelled_at && !t.completed_at ? 'cancelled' : undefined} />
                    </div>
                    <div className="mt-3 flex flex-wrap items-center gap-1.5">
                      <span className="mr-1 font-mono text-[10px] uppercase tracking-wider text-muted-foreground">Jump to</span>
                      {CHECKPOINTS.map((c) => {
                        const at = c.at(t);
                        const past = !!at && new Date(at).getTime() <= new Date(d.clock_now).getTime();
                        return <button key={c.k} data-testid={`button-checkpoint-${c.k}-${t.id}`} disabled={cp.isPending || done || past} title={past ? 'Already in the past' : undefined}
                          onClick={() => jump(t.id, c.k)} className="rounded-full border border-input px-2.5 py-1 font-mono text-[11px] hover:bg-muted disabled:opacity-35">{c.label}</button>;
                      })}
                    </div>
                    {!done && (
                      <div className="mt-3 flex flex-wrap gap-2">
                        {!t.driver_id && !off && <Btn testId={`button-ops-quote-${t.id}`} tone="ghost" disabled={!t.final_deadline || new Date(d.clock_now) > new Date(t.final_deadline)} busy={busy(t.id, 'quote')} onClick={() => run(t.id, { action: 'quote' })}>Quote legacy leg</Btn>}
                        {ready && off && <Btn testId={`button-activate-${t.id}`} tone="ghost" busy={busy(t.id, 'activate')} onClick={() => run(t.id, { action: 'activate', offer_id: off.id, driver_id: off.proposed_driver_id })}>Activate</Btn>}
                        <Btn testId={`button-dispatch-${t.id}`} tone="secondary" disabled={!t.driver_id || !!t.dispatched_at} busy={busy(t.id, 'dispatch')} onClick={() => run(t.id, { action: 'dispatch', driver_id: t.driver_id })}>Dispatch</Btn>
                        <Btn testId={`button-ops-complete-${t.id}`} disabled={!t.dispatched_at || !t.completion_at || new Date(d.clock_now) < new Date(t.completion_at)} busy={busy(t.id, 'complete')} onClick={() => run(t.id, { action: 'complete', driver_id: t.completing_driver_id ?? t.driver_id })}>Complete</Btn>
                        {t.status === 'replacement_pending' && <Btn testId={`button-replacement-${t.id}`} tone="ghost" busy={busy(t.id, 'resolve_replacement')} onClick={() => run(t.id, { action: 'resolve_replacement' })}>Replacement search</Btn>}
                      </div>
                    )}
                    {t.completed_at && (
                      <div className="mt-3 flex flex-wrap gap-2">
                        <input data-testid={`input-refund-reason-${t.id}`} value={reasons[t.id] ?? ''} onChange={(e) => setReasons({ ...reasons, [t.id]: e.target.value })} placeholder="Service adjustment reason"
                          className="min-w-0 flex-1 rounded-full border border-input bg-background px-3 py-1.5 text-sm" />
                        <Btn testId={`button-refund-${t.id}`} tone="danger" disabled={!(reasons[t.id] ?? '').trim()} busy={busy(t.id, 'refund')} onClick={() => run(t.id, { action: 'refund', reason: reasons[t.id].trim() })}>Refund</Btn>
                      </div>
                    )}
                  </div>
                );
              })}</div>
            )}
          </Panel>

          <div className="grid gap-5 lg:grid-cols-2">
            <Panel className="rise">
              <Eyebrow>Event log · simulated time</Eyebrow>
              {events.length === 0 ? <div className="py-4 text-sm text-muted-foreground">No events recorded yet.</div> : (
                <div className="mt-3 max-h-96 divide-y divide-border overflow-auto">{events.map((e) => (
                  <div key={e.id} data-testid={`row-event-${e.id}`} className="py-2 text-sm">
                    <div className="flex justify-between gap-2"><b>{ACTION_LABEL[e.action] ?? e.action.replace(/_/g, ' ')}</b><span className="font-mono text-[11px] text-muted-foreground">{stamp(e.simulated_at)}</span></div>
                    <div className="text-muted-foreground">{e.message}</div>
                    <div className="font-mono text-[10px] text-muted-foreground">trip {e.trip_id}{e.driver_id ? ` · ${dn(e.driver_id)}` : ''}</div>
                  </div>
                ))}</div>
              )}
            </Panel>
            <Panel className="rise">
              <Eyebrow>Finance · simulated</Eyebrow>
              <dl className="mt-3 grid grid-cols-2 gap-3 font-mono text-sm sm:grid-cols-3">
                <Stat k="Wallet total" v={jod(d.wallet_balance_fils)} /><Stat k="Held" v={jod(d.wallet_held_fils ?? 0)} /><Stat k="Available" v={jod(d.wallet_available_fils ?? d.wallet_balance_fils)} />
                <Stat k="Credit liability" v={jod(d.unused_credit_liability_fils ?? 0)} /><Stat k="Platform balance" v={jod(d.platform_balance_fils ?? 0)} /><Stat k="Platform contribution" v={jod(d.platform_contribution_fils ?? 0)} />
              </dl>
              <div className="mt-4"><Eyebrow>Holds</Eyebrow>
                {(d.holds ?? []).length === 0 ? <div className="py-2 text-sm text-muted-foreground">No holds.</div> : (d.holds ?? []).map((h) => (
                  <div key={h.id} className="flex justify-between py-1 font-mono text-xs"><span>trip {h.trip_id}</span><span>{jod(h.amount_fils)} · {h.status}</span></div>))}
              </div>
              <div className="mt-3"><Eyebrow>Driver payouts</Eyebrow>
                {(d.driver_payouts ?? []).length === 0 ? <div className="py-2 text-sm text-muted-foreground">No payouts.</div> : (d.driver_payouts ?? []).map((p) => (
                  <div key={p.id} className="flex justify-between py-1 font-mono text-xs"><span>{dn(p.driver_id)} · trip {p.trip_id} · debit {p.debit_id}</span><span className="text-secondary">{jod(p.amount_fils)}</span></div>))}
              </div>
              <div className="mt-3"><Eyebrow>Wallet ledger</Eyebrow>
                <div className="max-h-60 divide-y divide-border overflow-auto">{[...d.wallet_entries].reverse().map((w) => (
                  <div key={w.id} className="flex items-center justify-between gap-2 py-1.5 text-xs">
                    <span><span className="capitalize">{w.kind.replace(/_/g, ' ')}</span><span className="block font-mono text-[10px] text-muted-foreground">{w.id} · {stamp(w.created_at)}{w.trip_id ? ` · trip ${w.trip_id}` : ''}{w.original_debit_id ? ` · reverses ${w.original_debit_id}` : ''}</span></span>
                    <span className={cn('font-mono', w.amount_fils < 0 ? 'text-destructive' : 'text-secondary')}>{w.amount_fils > 0 ? '+' : ''}{jod(w.amount_fils)}</span>
                  </div>))}</div>
              </div>
            </Panel>
          </div>

          <div className="grid gap-5 lg:grid-cols-[1.3fr_1fr]">
            <Panel className="rise">
              <div className="flex justify-between"><Eyebrow>Current demo booking pricing · API</Eyebrow>{pricing.data && <span className={cn('font-mono text-[11px]', pricing.data.verified ? 'text-secondary' : 'text-destructive')}>{pricing.data.verified ? 'verified' : 'not verified'}</span>}</div>
              {pricing.isError ? <div className="mt-2 text-sm text-destructive">{apiError(pricing.error)} <button className="underline" onClick={() => pricing.refetch()}>Retry</button></div> : !pricing.data ? <Skel className="mt-3 h-40" /> : (
                <table className="mt-3 w-full font-mono text-xs"><thead><tr className="text-left text-muted-foreground"><th className="py-1 font-normal">Line</th><th className="font-normal">Reference</th><th className="font-normal">Campus</th></tr></thead>
                  <tbody>{PRICE_ROWS.map(([k, l]) => (
                    <tr key={k} className="border-t border-border"><td className="py-1.5">{l}</td><td>{fmt(pricing.data.reference, k)}</td><td>{fmt(pricing.data.campus, k)}</td></tr>))}</tbody></table>
              )}
            </Panel>
            <Panel className="rise">
              <Eyebrow>Demo settings and assumptions</Eyebrow>
              {!s ? <div className="py-2 text-sm text-muted-foreground">No settings reported.</div> : (
                <dl className="mt-3 grid grid-cols-[1fr_auto] gap-y-1 font-mono text-xs">
                  {Object.entries(s).map(([k, v]) => (<Fragment key={k}><dt className="text-muted-foreground">{k.replace(/_/g, ' ')}</dt><dd className="text-right">{v === null ? 'unknown' : String(v)}</dd></Fragment>))}
                </dl>
              )}
              <p className="mt-3 text-[11px] text-muted-foreground">All values are demo assumptions. Replacement risk per driver is simulated (1000 or 2000 bps, maximum 3000). No late fees.</p>
            </Panel>
          </div>

          <Panel className="rise">
            <Eyebrow>Drivers</Eyebrow>
            <div className="mt-3 divide-y divide-border">{d.drivers.map((x) => (
              <div key={x.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5 text-sm">
                <span><b>{x.name}</b><span className="block font-mono text-xs text-muted-foreground">{x.vehicle} · {x.plate} · risk {x.replacement_risk_bps ?? 0} bps · capacity {x.capacity ?? 1} · payout {jod(x.payout_balance_fils ?? 0)}</span></span>
                <StatusPill status={x.status} />
              </div>))}</div>
          </Panel>
        </div>
      )}
      </details>
      <details className="mt-5" onToggle={e => setShowLab(e.currentTarget.open)}><summary className="ops-summary">Advanced simulator · policy settings and saved runs</summary>{showLab && <AssignmentExperiment />}</details>
    </Shell>
  );
}

const PRICE_ROWS: [keyof PriceBreakdown, string][] = [
  ['fare_fils', 'Fare'], ['commission_bps', 'Commission (bps)'], ['fee_fils', 'Platform fee'], ['payout_fils', 'Driver payout'],
  ['driver_operating_cost_fils', 'Driver operating cost'], ['pickup_cost_fils', 'Pickup cost'], ['platform_variable_cost_fils', 'Platform variable cost'],
  ['driver_contribution_fils', 'Driver contribution'], ['platform_contribution_before_ai_fils', 'Platform contribution before AI'], ['additional_ai_cost_fils', 'Additional AI cost'],
];
function fmt(p: PriceBreakdown, k: keyof PriceBreakdown) {
  const v = p[k];
  if (v === null || v === undefined) return 'unknown (null)';
  return k === 'commission_bps' ? String(v) : jod(v);
}
function Stat({ k, v }: { k: string; v: string }) {
  return <div><dt className="text-[10px] uppercase tracking-wider text-muted-foreground">{k}</dt><dd>{v}</dd></div>;
}
function Check({ label, win, at, alt }: { label: string; win: string; at?: string | null; alt?: string }) {
  return (
    <div className={cn('rounded-lg border px-2.5 py-1.5', at ? 'border-secondary/40 bg-secondary/10' : 'border-border bg-muted/50')}>
      <div className="uppercase tracking-wider text-muted-foreground">{label}</div>
      <div>{win}</div>
      <div className={at ? 'text-secondary' : 'text-muted-foreground'}>{at ? `${alt ?? 'checked'} ${stamp(at)}` : 'not checked'}</div>
    </div>
  );
}
