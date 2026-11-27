import { Btn } from './action-button';
import { TripClock } from './trip-clock';
import type { DemoState, Trip } from '@workspace/api-client-react';
import { Eyebrow } from '@/components/kit';
import { useTripAction, currentOffer, offerLive, inWindow, before, isFinal, jod, stamp } from '@/lib/campus';
import { cn } from '@/lib/utils';

export function StudentActions({ trip, demo }: { trip: Trip; demo: DemoState }) {
  const { run, busy } = useTripAction();
  const now = demo.clock_now;
  const offer = currentOffer(trip, demo.offers);
  const live = offerLive(offer, now);
  const proposed = demo.drivers.find((d) => d.id === offer?.proposed_driver_id);
  const done = isFinal(trip.status);
  const hold = (demo.holds ?? []).find((h) => h.trip_id === trip.id && h.status === 'open');
  const canQuote = !done && !trip.driver_id && !hold && before(now, trip.final_deadline) && (!offer || !live);
  const eveningOpen = inWindow(now, trip.evening_opens_at, trip.evening_deadline);
  const cancelEligible = !done && !trip.dispatched_at && before(now, trip.dispatch_at);
  return (
    <div className="mx-5 mb-4 rounded-xl bg-muted/60 p-4" data-testid={`panel-student-actions-${trip.id}`}>
      <TripClock trip={trip} now={now} role="student" />
      {offer && !trip.driver_id && !done ? (
        <div className="grid gap-3 md:grid-cols-[1fr_auto] md:items-center">
          <div className="grid grid-cols-2 gap-x-6 gap-y-1 text-sm sm:grid-cols-4">
            <div><Eyebrow>Fare</Eyebrow><b className="font-mono" data-testid={`text-offer-fare-${trip.id}`}>{jod(offer.price.fare_fils)}</b></div>
            <div><Eyebrow>Driver payout</Eyebrow><span className="font-mono">{jod(offer.price.payout_fils)}</span></div>
            <div><Eyebrow>Proposed driver</Eyebrow>{proposed ? proposed.name : <span className="text-muted-foreground">None proposed</span>}</div>
            <div><Eyebrow>{live ? 'Expires' : 'Expired'}</Eyebrow><span className={cn('font-mono', !live && 'text-destructive')}>{stamp(offer.expires_at)}</span></div>
            <div className="col-span-full mt-1 font-mono text-[11px] text-muted-foreground">
              Offer {offer.id}{offer.replacement ? ' · replacement' : ''} · fare {offer.student_accepted_at ? 'accepted' : 'pending'} · payout {offer.driver_accepted_at ? 'accepted' : 'pending'}
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            {offer.status === 'no_driver' && <span className="text-sm">{offer.reason || 'No eligible driver is available for this leg.'}</span>}
            {canQuote && <Btn testId={`button-quote-${trip.id}`} busy={busy(trip.id, 'quote')} onClick={() => run(trip.id, { action: 'quote' })}>Request new quote</Btn>}
            {live && proposed && !offer.student_accepted_at && (
              <Btn testId={`button-accept-fare-${trip.id}`} busy={busy(trip.id, 'accept_price')}
                onClick={() => run(trip.id, { action: 'accept_price', offer_id: offer.id, driver_id: offer.proposed_driver_id, accepted_amount_fils: offer.price.fare_fils })}>
                Accept {jod(offer.price.fare_fils)} and hold credit
              </Btn>
            )}
            {offer.student_accepted_at && proposed && <span className="text-xs text-muted-foreground">Fare held{hold ? ` (${jod(hold.amount_fils)})` : ''}. Waiting for driver payout acceptance.</span>}
          </div>
        </div>
      ) : canQuote ? (
        <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
          <span className="text-muted-foreground">No priced offer on this leg yet.</span>
          <Btn testId={`button-quote-${trip.id}`} busy={busy(trip.id, 'quote')} onClick={() => run(trip.id, { action: 'quote' })}>Get a priced offer</Btn>
        </div>
      ) : null}

      {trip.driver_id && !done && (
        <div className="flex flex-wrap items-center justify-between gap-3 text-sm">
          <div className="space-y-0.5">
            <div>Evening check: {trip.evening_confirmed_at ? <b className="text-secondary">confirmed {stamp(trip.evening_confirmed_at)}</b> : <span className="font-mono">opens {stamp(trip.evening_opens_at)}, closes {stamp(trip.evening_deadline)}</span>}</div>
            <div className="text-xs text-muted-foreground">Final check: {trip.final_confirmed_at ? `confirmed ${stamp(trip.final_confirmed_at)}` : `${stamp(trip.final_opens_at)} to ${stamp(trip.final_deadline)}`}</div>
          </div>
          {trip.evening_confirmed_at && !trip.final_confirmed_at && <Btn testId={`student-final-${trip.id}`} tone="secondary"
            disabled={!inWindow(now, trip.final_opens_at, trip.final_deadline)} busy={busy(trip.id, 'student_final_confirm')}
            onClick={() => run(trip.id, { action: 'student_final_confirm' })}>Confirm final pickup</Btn>}
          {!trip.evening_confirmed_at && (
            <Btn testId={`button-evening-confirm-${trip.id}`} tone="secondary" disabled={!eveningOpen} busy={busy(trip.id, 'evening_confirm')}
              title={eveningOpen ? undefined : 'Only inside the evening window'} onClick={() => run(trip.id, { action: 'evening_confirm' })}>
              Confirm I am riding
            </Btn>
          )}
        </div>
      )}

      {!done && (
        <div className="mt-3 flex items-center justify-between gap-2 border-t border-border pt-3 text-xs text-muted-foreground">
          <span>{cancelEligible ? 'Early cancellation available before dispatch cutoff. Open credit holds are released; no late fees.' : 'Eligible pre-dispatch cancellation window has passed. Late fees are disabled.'}</span>
          <Btn testId={`button-cancel-${trip.id}`} tone="danger" disabled={!cancelEligible} busy={busy(trip.id, 'cancel')} onClick={() => run(trip.id, { action: 'cancel' })}>Cancel leg</Btn>
        </div>
      )}
      {done && <div className="text-xs text-muted-foreground">{trip.completed_at ? `Completed ${stamp(trip.completed_at)}` : trip.cancelled_at ? `Cancelled ${stamp(trip.cancelled_at)}` : 'Closed.'}</div>}
    </div>
  );
}
