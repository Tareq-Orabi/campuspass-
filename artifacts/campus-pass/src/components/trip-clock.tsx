import { useAdvanceCheckpoint, type ClockCheckpointCheckpoint, type Trip } from '@workspace/api-client-react';
import { useInvalidateAll, apiError } from '@/lib/campus';
import { Btn } from './action-button';

type Step = [ClockCheckpointCheckpoint, string | undefined, string];
export function TripClock({ trip, now, role }: { trip: Trip; now: string; role: 'student' | 'driver' }) {
  const jump = useAdvanceCheckpoint();
  const invalidate = useInvalidateAll();
  let step: Step | undefined;
  if (trip.status === 'replacement_pending' && role === 'student')
    step = ['replacement_cutoff', trip.final_deadline && new Date(Date.parse(trip.final_deadline) + 1000).toISOString(), 'replacement cutoff'];
  if (trip.status === 'active') {
    if (!trip.evening_confirmed_at && role === 'student') step = ['evening', trip.evening_opens_at, 'evening check'];
    else if (trip.evening_confirmed_at && !trip.final_confirmed_at) step = ['final', trip.final_opens_at, 'final check'];
    else if (trip.evening_confirmed_at && trip.final_confirmed_at && role === 'driver') step = ['dispatch', trip.dispatch_at, 'dispatch'];
  }
  if (trip.status === 'dispatched' && role === 'driver') step = ['completion', trip.completion_at, 'completion'];
  if (!step || !step[1] || Date.parse(step[1]) <= Date.parse(now)) return null;
  const [checkpoint, , label] = step;
  return <div className="my-2"><Btn testId={`clock-${checkpoint}-${trip.id}`} tone="ghost" busy={jump.isPending}
    onClick={() => jump.mutate({ data: { trip_id: trip.id, checkpoint } }, { onSuccess: invalidate })}>Demo clock → {label}</Btn>
    {jump.error && <p role="alert" className="mt-1 text-xs text-destructive">{apiError(jump.error)}</p>}</div>;
}
