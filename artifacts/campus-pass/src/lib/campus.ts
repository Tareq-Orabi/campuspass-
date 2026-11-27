import { useEffect } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import {
  useGetDemo,
  useListTrips,
  useGetHealth,
  getGetDemoQueryKey,
  getListTripsQueryKey,
  getGetHealthQueryKey,
  useGetPricingFixture,
  getGetPricingFixtureQueryKey,
  useTransitionTrip,
  type DemoState,
  type Offer,
  type Trip,
  type TripAction,
} from '@workspace/api-client-react';
import { useToast } from '@/hooks/use-toast';

export const TZ = 'Asia/Amman';
export const REFRESH_MS = 15000;
export const DAY_LABELS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
export const DAY_LONG = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];

export function useDemo() {
  return useGetDemo({ query: { queryKey: getGetDemoQueryKey(), refetchInterval: REFRESH_MS } });
}
export function useTrips() {
  return useListTrips({ query: { queryKey: getListTripsQueryKey(), refetchInterval: REFRESH_MS } });
}
export function usePricing() {
  return useGetPricingFixture({ query: { queryKey: getGetPricingFixtureQueryKey(), staleTime: 60000 } });
}

export const ACTION_LABEL: Record<string, string> = {
  student_final_confirm: 'Final pickup confirmed', decline: 'Offer declined', quote: 'Quote requested', accept_price: 'Fare accepted', accept_payout: 'Payout accepted', activate: 'Booking activated',
  evening_confirm: 'Evening check confirmed', final_confirm: 'Final check confirmed', dispatch: 'Dispatched', complete: 'Trip completed',
  cancel: 'Trip cancelled', withdraw: 'Driver withdrew', resolve_replacement: 'Replacement search run', refund: 'Service adjustment refunded',
};

/** Runs a trip lifecycle action with a fresh request key; the server response (DemoState) is authoritative. */
export function useTripAction() {
  const m = useTransitionTrip();
  const invalidate = useInvalidateAll();
  const { toast } = useToast();
  const run = (tripId: string, data: Omit<TripAction, 'request_key'>, after?: (s: DemoState) => void) => {
    m.mutate({ tripId, data: { ...data, request_key: crypto.randomUUID() } }, {
      onSuccess: (s) => { invalidate(); toast({ title: ACTION_LABEL[data.action] ?? data.action, description: `Trip ${tripId} at simulated ${hhmm(s.clock_now)}` }); after?.(s); },
      onError: (e) => toast({ variant: 'destructive', title: 'Server refused the action', description: apiError(e) }),
    });
  };
  const busy = (tripId: string, action?: string) => m.isPending && m.variables?.tripId === tripId && (!action || m.variables?.data.action === action);
  return { run, busy, pending: m.isPending };
}

export function currentOffer(trip: Trip, offers: Offer[] | undefined): Offer | undefined {
  const list = (offers ?? []).filter((o) => o.trip_id === trip.id);
  return list.find((o) => o.id === trip.offer_id) ?? list.at(-1);
}
export function offerLive(o: Offer | undefined, now: string) {
  if (!o) return false;
  const st = (o.status ?? 'open').toLowerCase();
  if (['expired', 'withdrawn', 'cancelled', 'superseded', 'declined', 'void', 'no_driver'].includes(st)) return false;
  return new Date(o.expires_at).getTime() >= new Date(now).getTime();
}
export function inWindow(now: string, from?: string, to?: string) {
  if (!from || !to) return false;
  const n = new Date(now).getTime();
  return n >= new Date(from).getTime() && n <= new Date(to).getTime();
}
export function before(now: string, t?: string) {
  return !!t && new Date(now).getTime() < new Date(t).getTime();
}
export function isFinal(status: string) {
  return ['completed', 'cancelled', 'canceled', 'refunded', 'failed', 'unfulfilled'].includes(status.toLowerCase());
}
export function stamp(iso?: string | null) {
  return iso ? `${dayDate(iso)} ${hhmm(iso)}` : '--';
}

export function useHealth() {
  return useGetHealth({ query: { queryKey: getGetHealthQueryKey(), refetchInterval: 30000 } });
}
export function useInvalidateAll() {
  const qc = useQueryClient();
  return () => {
    qc.invalidateQueries({ queryKey: getGetDemoQueryKey() });
    qc.invalidateQueries({ queryKey: getListTripsQueryKey() });
    qc.invalidateQueries({ queryKey: getGetHealthQueryKey() });
    qc.invalidateQueries({ queryKey: getGetPricingFixtureQueryKey() });
  };
}

export function jod(fils: number) {
  return `${(fils / 1000).toFixed(3)} JOD`;
}
export function km(m: number) {
  return `${(m / 1000).toFixed(1)} km`;
}
export function mins(s: number) {
  return `${Math.round(s / 60)} min`;
}
export function hhmm(iso: string) {
  return new Intl.DateTimeFormat('en-GB', { timeZone: TZ, hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date(iso));
}
export function dayDate(iso: string) {
  return new Intl.DateTimeFormat('en-GB', { timeZone: TZ, weekday: 'short', day: 'numeric', month: 'short' }).format(new Date(iso));
}
export function fullStamp(iso: string) {
  return new Intl.DateTimeFormat('en-GB', { timeZone: TZ, weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date(iso));
}
/** "YYYY-MM-DDTHH:mm" in Amman local time, for datetime-local inputs */
export function toLocalInput(iso: string) {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false }).formatToParts(new Date(iso));
  const g = (t: string) => parts.find((p) => p.type === t)?.value ?? '00';
  const h = g('hour') === '24' ? '00' : g('hour');
  return `${g('year')}-${g('month')}-${g('day')}T${h}:${g('minute')}`;
}
/** Amman is fixed UTC+03:00 */
export function fromLocalInput(v: string) {
  return `${v}:00+03:00`;
}
export function shiftIso(iso: string, minutes: number) {
  return fromLocalInput(toLocalInput(new Date(new Date(iso).getTime() + minutes * 60000).toISOString()));
}

export function apiError(err: unknown): string {
  const e = err as { data?: { detail?: unknown }; message?: string } | null;
  const d = e?.data?.detail;
  if (typeof d === 'string') return d;
  if (Array.isArray(d))
    return d.map((x: { msg?: string; loc?: unknown[] }) => `${x.loc ? String(x.loc[x.loc.length - 1]) + ': ' : ''}${x.msg ?? ''}`).join('; ');
  return e?.message ?? 'Something went wrong';
}

export function statusInfo(status: string) {
  const s = status.toLowerCase();
  if (['requested', 'pending', 'open', 'scheduled', 'unassigned', 'quoted', 'offered', 'price_accepted', 'payout_accepted', 'replacement_needed', 'replacement_pending', 'awaiting_driver'].includes(s))
    return { label: status.replace(/_/g, ' '), tone: 'wait', note: 'Not yet a booking. A driver is only reserved once the booking is activated.' };
  if (['assigned', 'confirmed', 'accepted', 'active', 'activated', 'evening_confirmed', 'final_confirmed', 'dispatched'].includes(s))
    return { label: status.replace(/_/g, ' '), tone: 'ok', note: 'Booking active with a reserved driver.' };
  if (['completed', 'done'].includes(s)) return { label: status.replace(/_/g, ' '), tone: 'done', note: 'Trip finished.' };
  if (['cancelled', 'canceled', 'failed', 'expired', 'withdrawn', 'unfulfilled'].includes(s)) return { label: status.replace(/_/g, ' '), tone: 'bad', note: 'This trip will not run; any eligible open hold was released.' };
  return { label: status.replace(/_/g, ' '), tone: 'wait', note: 'Status reported by the server.' };
}

export function usePageMeta(title: string, description: string) {
  useEffect(() => {
    document.title = `${title} · Jeeny Campus Pass (demo)`;
    let m = document.querySelector('meta[name="description"]');
    if (!m) {
      m = document.createElement('meta');
      m.setAttribute('name', 'description');
      document.head.appendChild(m);
    }
    m.setAttribute('content', description);
  }, [title, description]);
}
