import { useState } from 'react';
import { Link } from 'wouter';
import { Shell } from '@/components/shell';
import { PageHead, Skel, ErrorState, Empty } from '@/components/kit';
import { TripCard } from '@/components/trip-card';
import { useDemo, useTrips, apiError, dayDate, usePageMeta } from '@/lib/campus';
import { cn } from '@/lib/utils';

const FILTERS = ['all', 'outbound', 'return'] as const;

export default function Trips() {
  usePageMeta('My trips', 'Every Campus Pass trip request with its real status and record ID.');
  const trips = useTrips();
  const demo = useDemo();
  const [f, setF] = useState<(typeof FILTERS)[number]>('all');
  const list = (trips.data ?? []).filter((t) => f === 'all' || t.direction === f).sort((a, b) => a.pickup_at.localeCompare(b.pickup_at));
  const days = new Map<string, typeof list>();
  for (const trip of list) days.set(trip.service_day, [...(days.get(trip.service_day) ?? []), trip]);
  return (
    <Shell>
      <PageHead kicker="Student · trips" title="Every request, as it stands.">
        <div className="flex rounded-full border border-border p-1">
          {FILTERS.map((x) => (
            <button key={x} data-testid={`button-filter-${x}`} aria-pressed={f === x} onClick={() => setF(x)}
              className={cn('rounded-full px-3 py-1 text-sm capitalize transition-colors', f === x ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:text-foreground')}>{x}</button>
          ))}
        </div>
      </PageHead>
      {trips.isError ? (
        <ErrorState message={apiError(trips.error)} onRetry={() => trips.refetch()} />
      ) : trips.isLoading ? (
        <div className="space-y-4"><Skel className="h-48" /><Skel className="h-48" /></div>
      ) : list.length === 0 ? (
        <Empty title="Nothing in this lane" body="No trips match this filter yet." action={<Link href="/plan" className="font-semibold text-primary">Build a plan</Link>} />
      ) : (
        <div className="space-y-8">{[...days].map(([day, rides]) => <section key={day}>
          <h2 className="mb-3 text-lg font-bold">{dayDate(`${day}T12:00:00+03:00`)}</h2>
          <div className="space-y-4">{rides.map((t, i) => <TripCard key={t.id} trip={t} drivers={demo.data?.drivers ?? []} index={i} demo={demo.data} />)}</div>
        </section>)}</div>
      )}
    </Shell>
  );
}
