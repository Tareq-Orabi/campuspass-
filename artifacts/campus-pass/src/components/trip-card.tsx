import { useRef } from 'react';
import { ArrowRight, Clock, Flag, UserRound } from 'lucide-react';
import type { DemoState, Driver, Trip } from '@workspace/api-client-react';
import { StudentActions } from '@/components/student-actions';
import { StatusPill } from '@/components/kit';
import { dayDate, hhmm, jod, km, mins, statusInfo } from '@/lib/campus';
import { cn } from '@/lib/utils';

export function TripCard({ trip, drivers, index = 0, demo }: { trip: Trip; drivers: Driver[]; index?: number; demo?: DemoState }) {
  const preferred = drivers.find((d) => d.id === trip.preferred_driver_id);
  const assigned = trip.driver_id ? drivers.find((d) => d.id === trip.driver_id) : null;
  const out = trip.direction === 'outbound';
  const sheet = useRef<HTMLDialogElement>(null);
  return (
    <article
      data-testid={`card-trip-${trip.id}`}
      style={{ animationDelay: `${index * 70}ms` }}
      className="rise group relative overflow-hidden rounded-2xl border border-card-border bg-card transition-transform duration-300 hover:-translate-y-0.5"
    >
      <div className={cn('flex items-center justify-between px-5 py-3 text-sm', out ? 'bg-foreground text-background' : 'bg-secondary text-secondary-foreground')}>
        <span className="font-mono text-[11px] uppercase tracking-[0.2em]">{out ? 'Outbound · to campus' : 'Return · to home'}</span>
        <span className="font-mono text-[11px] opacity-80">{dayDate(trip.service_day + 'T12:00:00+03:00')}</span>
      </div>
      <div className="grid gap-5 p-5 md:grid-cols-[1fr_auto]">
        <div>
          <div className="flex items-baseline gap-3">
            <span className="text-4xl font-extrabold tabular-nums tracking-tight">{hhmm(trip.pickup_at)}</span>
            {trip.mode === 'flex' && (
              <span className="font-mono text-sm text-muted-foreground">to {hhmm(trip.pickup_window_end)}</span>
            )}
            <ArrowRight className="h-5 w-5 text-primary transition-transform group-hover:translate-x-1" />
            <span className="text-2xl font-semibold tabular-nums">{hhmm(trip.arrival_deadline)}</span>
          </div>
          <div className="mt-1 text-sm text-muted-foreground">
            {trip.origin} <span className="text-primary">→</span> {trip.destination}
          </div>
          <div className="mt-4 flex flex-wrap gap-x-5 gap-y-2 text-sm">
            <span className="inline-flex items-center gap-1.5"><Clock className="h-3.5 w-3.5 text-muted-foreground" />{trip.mode === 'flex' ? 'Campus Flex window' : 'Campus Standard fixed pickup'}</span>
            <span className="inline-flex items-center gap-1.5"><Flag className="h-3.5 w-3.5 text-muted-foreground" />Hard arrival by {hhmm(trip.arrival_deadline)}</span>
          </div>
        </div>
        <div className="flex flex-col items-start gap-2 md:items-end">
          <StatusPill status={trip.status} />
          <div className="font-mono text-2xl font-semibold">{trip.fare_fils > 0 ? jod(trip.fare_fils) : 'Pending quote'}</div>
          <div className="font-mono text-xs text-muted-foreground">{km(trip.distance_metres)} · {mins(trip.duration_seconds)}</div>
        </div>
      </div>
      {demo && <StudentActions trip={trip} demo={demo} />}
      <div className="ticket-edge dash-line mx-5" />
      <div className="flex flex-col gap-2 px-5 py-3 text-xs md:flex-row md:items-center md:justify-between">
        <span className="inline-flex items-center gap-1.5 text-muted-foreground">
          <UserRound className="h-3.5 w-3.5" />
          {assigned ? (
            <>Driver: <b className="text-foreground">{assigned.name}</b> · {assigned.vehicle}</>
          ) : (
            <>No driver reserved. {statusInfo(trip.status).note}{preferred ? ` Familiar preference: ${preferred.name}, only if feasible.` : ''}</>
          )}
        </span>
        <span data-testid={`text-trip-id-${trip.id}`} className="hidden font-mono text-[11px] text-muted-foreground md:inline">ID {trip.id}</span>
        <button type="button" className="min-h-11 self-start font-semibold text-primary md:hidden" aria-haspopup="dialog" aria-label={`Details for trip ${trip.id}`} onClick={() => sheet.current?.showModal()}>Trip details</button>
      </div>
      <dialog ref={sheet} className="trip-sheet border border-border bg-card p-0 text-foreground" aria-label={`Trip ${trip.id} details`}>
        <div className="sticky top-0 flex items-center justify-between border-b border-border bg-card p-4"><b>Trip details</b><button type="button" className="min-h-11 px-3 font-semibold text-primary" onClick={() => sheet.current?.close()}>Close</button></div>
        <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-3 p-5 text-sm">
          <dt className="text-muted-foreground">Route</dt><dd>{trip.origin} → {trip.destination}</dd>
          <dt className="text-muted-foreground">Pickup</dt><dd>{dayDate(trip.service_day + 'T12:00:00+03:00')} at {hhmm(trip.pickup_at)}{trip.mode === 'flex' ? `–${hhmm(trip.pickup_window_end)}` : ''}</dd>
          <dt className="text-muted-foreground">Arrival by</dt><dd>{hhmm(trip.arrival_deadline)}</dd>
          <dt className="text-muted-foreground">Driver</dt><dd>{assigned ? `${assigned.name} · ${assigned.vehicle}` : 'Pending acceptance or assignment'}</dd>
          <dt className="text-muted-foreground">Status</dt><dd>{statusInfo(trip.status).label}</dd>
          <dt className="text-muted-foreground">Fare</dt><dd>{trip.fare_fils > 0 ? jod(trip.fare_fils) : 'Pending quote'} · simulated</dd>
          <dt className="text-muted-foreground">Record</dt><dd className="break-all font-mono text-xs">{trip.id}</dd>
        </dl>
      </dialog>
    </article>
  );
}
