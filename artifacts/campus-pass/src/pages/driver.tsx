import { useState } from 'react';
import { TripClock } from '@/components/trip-clock';
import type { Trip } from '@workspace/api-client-react';
import { Shell } from '@/components/shell';
import { PageHead, Panel, Skel, ErrorState, Empty, Eyebrow, StatusPill } from '@/components/kit';
import { Btn } from '@/components/action-button';
import { useDemo, useTripAction, apiError, hhmm, dayDate, jod, km, usePageMeta, offerLive, inWindow, isFinal, stamp } from '@/lib/campus';
import { cn } from '@/lib/utils';

export default function DriverPage() {
  usePageMeta('Driver view', 'Simulated driver view: proposed Campus Pass offers, payout acceptance, final checks and completion.');
  const demo = useDemo();
  const { run, busy } = useTripAction();
  const [sel, setSel] = useState<string | null>(null);
  const d = demo.data;
  const drivers = d?.drivers ?? [];
  const me = drivers.find((x) => x.id === sel) ?? drivers[0];
  const trips = d?.trips ?? [];
  const tripOf = (id: string) => trips.find((t) => t.id === id);
  const proposed = (d?.offers ?? []).filter((o) => {
    const trip = tripOf(o.trip_id);
    return me && trip && trip.offer_id === o.id && !isFinal(trip.status) && o.proposed_driver_id === me.id && !o.driver_accepted_at && offerLive(o, d!.clock_now) && !trip.driver_id;
  }).sort((a, b) => (tripOf(a.trip_id)?.pickup_at ?? '').localeCompare(tripOf(b.trip_id)?.pickup_at ?? ''));
  const mine = trips.filter((t) => me && t.driver_id === me.id).sort((a, b) => a.pickup_at.localeCompare(b.pickup_at));
  const payouts = (d?.driver_payouts ?? []).filter((p) => me && p.driver_id === me.id);

  return (
    <Shell>
      <PageHead kicker="Driver · simulated persona" title={me ? <>{me.name}</> : 'Driver view'}>
        {drivers.length > 1 && (
          <div className="flex flex-wrap gap-2">
            {drivers.map((x) => (
              <button key={x.id} data-testid={`button-driver-${x.id}`} aria-pressed={me?.id === x.id} onClick={() => setSel(x.id)}
                className={cn('rounded-full border px-3 py-1.5 text-sm font-semibold transition-colors', me?.id === x.id ? 'border-secondary bg-secondary text-secondary-foreground' : 'border-input hover:bg-muted')}>{x.name}</button>
            ))}
          </div>
        )}
      </PageHead>
      {demo.isError ? <ErrorState message={apiError(demo.error)} onRetry={() => demo.refetch()} /> : !d ? <div className="space-y-3"><Skel className="h-24" /><Skel className="h-40" /></div> : !me ? (
        <Empty title="No demo drivers" body="Reset the demo from Operations to restore seeded drivers." />
      ) : (
        <>
          <div className="grid gap-4 md:grid-cols-2">
            <Panel><Eyebrow>Availability · demo state</Eyebrow><div className="mt-2"><StatusPill status={me.status} /></div><p className="mt-2 text-sm">{me.vehicle} · {me.plate}</p><p className="text-xs text-muted-foreground">{me.eligible === false ? 'Not eligible' : 'Eligible'} · daily cap {me.personal_daily_cap ?? 6} rides</p></Panel>
            <Panel className="border-secondary bg-secondary text-secondary-foreground"><Eyebrow className="text-secondary-foreground/80">Completed payouts</Eyebrow><div data-testid="text-driver-payout" className="mt-2 font-mono text-2xl font-semibold">{jod(me.payout_balance_fils ?? 0)}</div><p className="mt-2 text-xs text-secondary-foreground/80">Simulated. Paid to the driver who completes the ride.</p></Panel>
          </div>
          <details className="mt-3"><summary className="ops-summary">Driver profile assumptions</summary><p className="text-sm">Rating {me.rating.toFixed(2)} · replacement risk {((me.replacement_risk_bps ?? 0) / 100).toFixed(1)}% · familiar preference {me.familiar ? 'yes' : 'no'}. Availability is reported by the shared demo state.</p></details>

          <h2 className="mb-1 mt-10 text-2xl font-extrabold">Offers proposed to you</h2>
          <p className="mb-3 text-sm text-muted-foreground">Accepting the exact payout reserves you only once the student fare is also accepted. Individual rides, capacity one, no overlapping commitments.</p>
          {proposed.length === 0 ? <Empty title="No live offers for this driver" body="Offers appear when a leg is quoted with you as the proposed driver. They expire after 30 minutes or at the dispatch cutoff." /> : (
            <div className="space-y-2">{proposed.map((o) => {
              const t = tripOf(o.trip_id);
              return (
                <div key={o.id} data-testid={`row-offer-${o.id}`} className="flex flex-col gap-3 rounded-xl border border-card-border bg-card p-4 md:flex-row md:items-center md:justify-between">
                  <div>{t ? <TripLine t={t} /> : <span className="font-mono text-xs">Trip {o.trip_id}</span>}
                    <p className="mt-1 text-xs text-muted-foreground">Modelled contribution {jod(o.price.driver_contribution_fils)} after operating {jod(o.price.driver_operating_cost_fils)} and pickup {jod(o.price.pickup_cost_fils)}.</p>
                  </div>
                  <div className="flex flex-wrap items-center gap-3">
                    <span className="font-mono text-xs text-muted-foreground">expires {stamp(o.expires_at)} · fare {o.student_accepted_at ? 'accepted' : 'pending'}</span>
                    <Btn testId={`button-accept-payout-${o.id}`} tone="secondary" busy={busy(o.trip_id, 'accept_payout')}
                      onClick={() => run(o.trip_id, { action: 'accept_payout', offer_id: o.id, driver_id: me.id, accepted_amount_fils: o.price.payout_fils })}>
                      Accept payout {jod(o.price.payout_fils)}
                    </Btn>
                    <Btn testId={`decline-${o.id}`} tone="ghost" busy={busy(o.trip_id, 'decline')}
                      onClick={() => run(o.trip_id, { action: 'decline', offer_id: o.id, driver_id: me.id })}>Decline</Btn>
                  </div>
                </div>
              );
            })}</div>
          )}

          <h2 className="mb-3 mt-10 text-2xl font-extrabold">Assigned to you</h2>
          {mine.length === 0 ? <Empty title="No assigned trips" body="Nothing is reserved for this driver. A trip appears here only after its booking is activated." /> : (
            <div className="space-y-2">{mine.map((t) => {
              const done = isFinal(t.status);
              const finalOpen = inWindow(d.clock_now, t.final_opens_at, t.final_deadline);
              const completer = (t.completing_driver_id ?? t.driver_id) === me.id;
              return (
                <div key={t.id} data-testid={`row-trip-${t.id}`} className="rounded-xl border border-card-border bg-card p-4">
                  <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between"><TripLine t={t} /><StatusPill status={t.status} /></div>
                  <TripClock trip={t} now={d.clock_now} role="driver" />
                  {!done && (
                    <div className="mt-3 flex flex-wrap items-center justify-between gap-3 border-t border-border pt-3 text-xs">
                      <span className="font-mono text-muted-foreground">final check {t.final_confirmed_at ? `done ${stamp(t.final_confirmed_at)}` : `${stamp(t.final_opens_at)} to ${stamp(t.final_deadline)}`} · completion at {stamp(t.completion_at)}</span>
                      <div className="flex flex-wrap gap-2">
                        {!t.final_confirmed_at && <Btn testId={`button-final-confirm-${t.id}`} tone="secondary" disabled={!finalOpen} busy={busy(t.id, 'final_confirm')} onClick={() => run(t.id, { action: 'final_confirm', driver_id: me.id })}>Final confirm</Btn>}
                        {!t.dispatched_at && t.evening_confirmed_at && t.final_confirmed_at && <Btn testId={`driver-dispatch-${t.id}`} disabled={!inWindow(d.clock_now, t.dispatch_at, t.dispatch_deadline)} busy={busy(t.id, 'dispatch')}
                          onClick={() => run(t.id, { action: 'dispatch', driver_id: me.id })}>Dispatch</Btn>}
                        {!t.dispatched_at && <Btn testId={`button-withdraw-${t.id}`} tone="danger" disabled={!t.dispatch_at || new Date(d.clock_now) >= new Date(t.dispatch_at)} busy={busy(t.id, 'withdraw')} onClick={() => run(t.id, { action: 'withdraw', driver_id: me.id })}>Withdraw</Btn>}
                        <Btn testId={`button-complete-${t.id}`} disabled={!completer || !t.dispatched_at || !t.completion_at || new Date(d.clock_now) < new Date(t.completion_at)} busy={busy(t.id, 'complete')} onClick={() => run(t.id, { action: 'complete', driver_id: me.id })}>Complete trip</Btn>
                      </div>
                    </div>
                  )}
                </div>
              );
            })}</div>
          )}

          <h2 className="mb-3 mt-10 text-2xl font-extrabold">Payouts</h2>
          {payouts.length === 0 ? <Empty title="No payouts yet" body="A payout is recorded when this driver completes a trip." /> : (
            <Panel><div className="divide-y divide-border">{payouts.map((p) => (
              <div key={p.id} className="flex justify-between py-2 text-sm"><span className="font-mono text-xs">trip {p.trip_id} · {stamp(p.created_at)}</span><b className="font-mono text-secondary">+{jod(p.amount_fils)}</b></div>
            ))}</div></Panel>
          )}
        </>
      )}
    </Shell>
  );
}

function TripLine({ t }: { t: Trip }) {
  return (
    <div className="grid grid-cols-[96px_1fr] items-center gap-3 text-sm">
      <span className="font-mono"><b className="text-lg">{hhmm(t.pickup_at)}</b><span className="block text-[11px] text-muted-foreground">{dayDate(t.pickup_at)}</span></span>
      <span className="min-w-0">{t.origin} to {t.destination}<span className="block font-mono text-xs text-muted-foreground">arrive by {hhmm(t.arrival_deadline)} · {km(t.distance_metres)} · {t.id}</span></span>
    </div>
  );
}
