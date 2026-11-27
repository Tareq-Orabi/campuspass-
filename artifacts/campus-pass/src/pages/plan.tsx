import { useEffect, useRef, useState } from 'react';
import { useLocation } from 'wouter';
import { Check, Loader2 } from 'lucide-react';
import { useCreatePlan, type PlanInput, type DaySchedule } from '@workspace/api-client-react';
import { Shell } from '@/components/shell';
import { PageHead, Panel, Eyebrow, ErrorState, Skel } from '@/components/kit';
import { useDemo, useInvalidateAll, DAY_LONG, DAY_LABELS, apiError, usePageMeta } from '@/lib/campus';
import { useToast } from '@/hooks/use-toast';
import { cn } from '@/lib/utils';

const SCHOOL_DAYS = [6, 0, 1, 2, 3];
const validTime = (value: string) => /^([01]\d|2[0-3]):[0-5]\d$/.test(value);
function windowEnd(start: string, minutes: number) {
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(start)) return '--:--';
  const [hour, minute] = start.split(':').map(Number);
  const end = (hour * 60 + minute + minutes) % 1440;
  return `${String(Math.floor(end / 60)).padStart(2, '0')}:${String(end % 60).padStart(2, '0')}`;
}
const DEFAULTS: PlanInput = {
  directions: ['outbound','return'], day_schedules: [], home: '', mode: 'standard', service_days: [6, 0, 1, 2, 3], pickup_time: '07:40', arrival_time: '08:30',
  return_time: '15:00', return_arrival_time: '16:00', flex_minutes: 15, flex_accepted: false, prefer_familiar_driver: true,
};

function TimeField({ id, label, value, onChange, hint }: { id: string; label: string; value: string; onChange: (v: string) => void; hint: string }) {
  return (
    <label className="block">
      <Eyebrow>{label}</Eyebrow>
      <input id={id} data-testid={`input-${id}`} type="time" value={value} onChange={(e) => onChange(e.target.value)}
        className="mt-1.5 w-full rounded-xl border border-input bg-background px-3 py-2.5 font-mono text-2xl font-semibold tabular-nums outline-none focus:border-primary focus:ring-2 focus:ring-primary/20" />
      <span className="mt-1 block text-xs text-muted-foreground">{hint}</span>
    </label>
  );
}

export default function PlanPage() {
  usePageMeta('Plan builder', 'Set your weekdays, fixed pickup, arrival deadlines and mode for Campus Pass.');
  const demo = useDemo();
  const invalidate = useInvalidateAll();
  const { toast } = useToast();
  const [, go] = useLocation();
  const [f, setF] = useState<PlanInput>(DEFAULTS);
  const [err, setErr] = useState<string | null>(null);
  const init = useRef(false);
  useEffect(() => {
    if (init.current || !demo.data) return;
    init.current = true;
    const p = demo.data.plans.at(-1);
    if (p) {
      const { id: _i, student_id: _s, ...rest } = p;
      setF({ ...DEFAULTS, ...rest, service_days: rest.service_days.filter((x) => SCHOOL_DAYS.includes(x)) });
    } else setF((x) => ({ ...x, home: demo.data!.student.home }));
  }, [demo.data]);
  const save = useCreatePlan();
  const set = <K extends keyof PlanInput>(k: K, v: PlanInput[K]) => setF((x) => ({ ...x, flex_accepted: false, [k]: v }));

  const [editDay, setEditDay] = useState('all');
  const editedDay = f.service_days.includes(Number(editDay)) && editDay !== 'all' ? Number(editDay) : null;
  const schedule: DaySchedule = f.day_schedules?.find(d => d.weekday === editedDay) ?? {
    weekday: editedDay ?? 6, directions: f.directions ?? ['outbound', 'return'], pickup_time: f.pickup_time,
    arrival_time: f.arrival_time, return_time: f.return_time, return_arrival_time: f.return_arrival_time,
  };
  const edit = <K extends Exclude<keyof DaySchedule, 'weekday'>>(k: K, v: DaySchedule[K]) => {
    if (editedDay === null) { setF(old => ({ ...old, flex_accepted: false, [k]: v })); return; }
    setF(old => ({ ...old, flex_accepted: false, day_schedules: [...(old.day_schedules ?? []).filter(item => item.weekday !== editedDay), { ...schedule, [k]: v }] }));
  };
  const issues: string[] = [];
  if (f.home.trim().length < 3) issues.push('Home pickup address needs at least 3 characters.');
  if (!f.service_days.length) issues.push('Pick at least one weekday.');
  for (const day of f.service_days) {
    const row = f.day_schedules?.find(item => item.weekday === day) ?? f;
    const directions = row.directions ?? ['outbound', 'return'];
    if (!SCHOOL_DAYS.includes(day)) issues.push('Only Sunday to Thursday can be selected.');
    if (!directions.length) issues.push(`${DAY_LONG[day]} needs at least one direction.`);
    if (directions.includes('outbound')) {
      if (!validTime(row.pickup_time) || !validTime(row.arrival_time)) issues.push(`${DAY_LONG[day]} outbound times are required.`);
      else if (row.pickup_time >= row.arrival_time) issues.push(`${DAY_LONG[day]} outbound pickup must be before the campus deadline.`);
    }
    if (directions.includes('return')) {
      if (!validTime(row.return_time) || !validTime(row.return_arrival_time)) issues.push(`${DAY_LONG[day]} return times are required.`);
      else if (row.return_time >= row.return_arrival_time) issues.push(`${DAY_LONG[day]} return pickup must be before the home deadline.`);
    }
  }
  if (f.mode === 'flex' && !f.flex_accepted) issues.push('Campus Flex needs your explicit consent to the pickup window.');

  const submit = () => {
    setErr(null);
    if (issues.length) return setErr(issues[0]);
    const data: PlanInput = { ...f, home: f.home.trim(), day_schedules: f.day_schedules?.filter(item => f.service_days.includes(item.weekday)), service_days: [...f.service_days].sort((a, b) => a - b), flex_accepted: f.mode === 'flex' ? f.flex_accepted : false };
    save.mutate({ data }, {
      onSuccess: () => {
        invalidate();
        toast({ title: 'Plan saved', description: 'Your selected rides are ready for review. Accept a quoted fare to hold credit.' });
        go('/student');
      },
      onError: (e) => setErr(apiError(e)),
    });
  };

  if (demo.isError) return <Shell><ErrorState message={apiError(demo.error)} onRetry={() => demo.refetch()} /></Shell>;
  if (!demo.data) return <Shell><Skel className="mb-4 h-16 w-2/3" /><Skel className="h-96" /></Shell>;

  return (
    <Shell>
      <PageHead kicker="Student · plan builder" title="Build your weekly pass" />
      <div className="grid gap-6 lg:grid-cols-[1fr_320px]">
        <div className="space-y-6">
          <Panel className="rise">
            <Eyebrow>Step 1 of 4</Eyebrow><h2 className="mt-1 mb-4 text-xl font-bold">Route</h2>
            <label className="block">
              <Eyebrow>Home pickup address</Eyebrow>
              <input data-testid="input-home" value={f.home} maxLength={120} onChange={(e) => set('home', e.target.value)} placeholder="e.g. Khalda, near Al-Razi circle"
                className="mt-1.5 w-full rounded-xl border border-input bg-background px-3 py-3 text-lg outline-none focus:border-primary focus:ring-2 focus:ring-primary/20" />
            </label>
          </Panel>
          <Panel className="rise">
            <Eyebrow>Step 2 of 4</Eyebrow><h2 className="mt-1 mb-4 text-xl font-bold">Week and times</h2>
            <div>
              <Eyebrow>Service weekdays</Eyebrow>
              <div className="mt-2 grid grid-cols-5 gap-1.5">
                {SCHOOL_DAYS.map((i) => {
                  const on = f.service_days.includes(i);
                  return (
                    <button key={i} type="button" title={DAY_LONG[i]} data-testid={`button-day-${i}`}
                      aria-pressed={on} onClick={() => set('service_days', on ? f.service_days.filter((x) => x !== i) : [...f.service_days, i])}
                      className={cn('rounded-xl border py-3 font-mono text-sm font-semibold transition-all active:scale-95', on ? 'border-foreground bg-foreground text-background' : 'border-input text-muted-foreground hover:border-foreground/40')}>
                      {DAY_LABELS[i]}
                    </button>
                  );
                })}
              </div>
              <p className="mt-2 text-xs text-muted-foreground">Sunday to Thursday only. Legs are created for upcoming service days after the current demo clock. The student evening check runs 18:00 to 22:00 the day before, so save before that window closes (for example, plan for Sunday while the clock is still Saturday before 17:00).</p>
            </div>
          </Panel>

          <Panel className="rise grid gap-6 md:grid-cols-2" style={{ animationDelay: '120ms' }}>
            <div className="flex flex-wrap items-center gap-4 md:col-span-2">
              <label className="text-sm">Edit schedule <select aria-label="Edit schedule" className="rounded border border-input bg-background p-2" value={editedDay ?? 'all'} onChange={e => setEditDay(e.target.value)}>
                <option value="all">Weekly defaults</option>{SCHOOL_DAYS.filter(d => f.service_days.includes(d)).map(d => <option key={d} value={d}>{DAY_LONG[d]}</option>)}
              </select></label>
              {(['outbound','return'] as const).map(direction => <label key={direction} className="text-sm capitalize"><input type="checkbox" checked={schedule.directions.includes(direction)}
                onChange={e => edit('directions', e.target.checked ? [...schedule.directions, direction] : schedule.directions.filter(d => d !== direction))} /> {direction}</label>)}
            </div>
            <div className="space-y-4">
              <div className="font-bold">Outbound · home to campus</div>
              <TimeField id="pickup-time" label={f.mode === 'flex' ? 'Window opens' : 'Fixed pickup'} value={schedule.pickup_time} onChange={(v) => edit('pickup_time', v)} hint="Asia/Amman" />
              <TimeField id="arrival-time" label="Hard arrival deadline" value={schedule.arrival_time} onChange={(v) => edit('arrival_time', v)} hint="At the campus gate, never later." />
            </div>
            <div className="space-y-4">
              <div className="font-bold">Return · campus to home</div>
              <TimeField id="return-time" label="Return pickup" value={schedule.return_time} onChange={(v) => edit('return_time', v)} hint="Asia/Amman" />
              <TimeField id="return-arrival-time" label="Home arrival deadline" value={schedule.return_arrival_time} onChange={(v) => edit('return_arrival_time', v)} hint="Separate from the morning deadline." />
            </div>
          </Panel>

          <Panel className="rise" style={{ animationDelay: '60ms' }}>
            <Eyebrow>Step 3 of 4</Eyebrow><h2 className="mt-1 mb-4 text-xl font-bold">Flexibility</h2>
            <div className="mt-2 grid gap-3 md:grid-cols-2">
              {(['standard', 'flex'] as const).map((m) => (
                <button key={m} type="button" data-testid={`button-mode-${m}`} aria-pressed={f.mode === m} onClick={() => set('mode', m)}
                  className={cn('rounded-2xl border-2 p-4 text-left transition-all', f.mode === m ? 'border-primary bg-primary/5' : 'border-input hover:border-foreground/30')}>
                  <div className="flex items-center justify-between font-bold">{m === 'standard' ? 'Campus Standard' : 'Campus Flex'}
                    {f.mode === m && <Check className="h-4 w-4 text-primary" />}</div>
                  <div className="mt-1 text-sm text-muted-foreground">{m === 'standard' ? 'Fixed pickup minute.' : 'Pickup window of 10 to 20 minutes. Arrival deadline unchanged.'}</div>
                </button>
              ))}
            </div>
            {f.mode === 'flex' && (
              <div className="rise mt-5 rounded-2xl bg-muted p-4">
                <div className="flex items-center justify-between"><Eyebrow>Window length</Eyebrow><span className="font-mono font-semibold">{f.flex_minutes} min</span></div>
                <input data-testid="input-flex-minutes" type="range" min={10} max={20} step={1} value={f.flex_minutes} onChange={(e) => set('flex_minutes', Number(e.target.value))} className="mt-2 w-full accent-[hsl(var(--primary))]" />
                <label className="mt-3 flex cursor-pointer items-start gap-3 text-sm">
                  <input data-testid="checkbox-flex-accepted" type="checkbox" checked={f.flex_accepted} onChange={(e) => set('flex_accepted', e.target.checked)} className="mt-0.5 h-4 w-4 accent-[hsl(var(--primary))]" />
                  <span>I accept a <b>{f.flex_minutes}-minute pickup window</b> from each selected start time shown in the weekly summary. Each arrival deadline stays fixed.</span>
                </label>
              </div>
            )}
            <div className="mt-5 border-t border-border pt-4">
            <label className="flex cursor-pointer items-start gap-3">
              <input data-testid="checkbox-familiar" type="checkbox" checked={f.prefer_familiar_driver} onChange={(e) => set('prefer_familiar_driver', e.target.checked)} className="mt-1 h-4 w-4 accent-[hsl(var(--primary))]" />
              <span><b>Prefer a familiar driver</b><span className="block text-sm text-muted-foreground">Used only when feasible. The proposed driver on each priced offer may differ; nothing is reserved until both fare and payout are accepted.</span></span>
            </label>
            </div>
          </Panel>


        </div>

        <aside className="lg:sticky lg:top-36 lg:self-start">
          <div className="rounded-2xl bg-foreground p-5 text-background">
            <Eyebrow className="text-background/70">Step 4 of 4</Eyebrow><h2 className="mt-1 text-lg font-bold">Review your schedule</h2>
            <div className="mt-3 text-2xl font-extrabold">{f.mode === 'flex' ? 'Campus Flex' : 'Campus Standard'}</div>
            <div className="mt-1 text-sm text-background/70">{SCHOOL_DAYS.filter((i) => f.service_days.includes(i)).map((i) => DAY_LABELS[i]).join(' · ') || 'No days'}</div>
            <div className="mt-4 space-y-1 font-mono text-sm">
              {SCHOOL_DAYS.filter(day => f.service_days.includes(day)).map(day => {
                const row = f.day_schedules?.find(item => item.weekday === day) ?? f;
                const dirs = row.directions ?? ['outbound', 'return'];
                return <div key={day} className="border-t border-background/20 py-1"><b>{DAY_LONG[day]}</b>
                  {dirs.includes('outbound') && <div>Out {row.pickup_time}{f.mode === 'flex' ? `–${windowEnd(row.pickup_time, f.flex_minutes)}` : ''} → by {row.arrival_time}</div>}
                  {dirs.includes('return') && <div>Back {row.return_time}{f.mode === 'flex' ? `–${windowEnd(row.return_time, f.flex_minutes)}` : ''} → by {row.return_arrival_time}</div>}
                </div>;
              })}
              {f.mode === 'flex' && <p>Pickup window: {f.flex_minutes} min from each start.</p>}
            </div>
            {issues.length > 0 && <ul className="mt-4 space-y-1 text-xs text-background/90">{issues.map((x) => <li key={x}>{x}</li>)}</ul>}
            {err && <div data-testid="text-plan-error" role="alert" className="mt-4 rounded-lg bg-destructive/20 p-2 text-xs">{err}</div>}
            <button data-testid="button-save-plan" disabled={save.isPending || issues.length > 0} title={issues[0]} onClick={submit}
              className="mt-5 flex w-full items-center justify-center gap-2 rounded-full bg-primary py-3 font-semibold text-primary-foreground transition-transform active:scale-[0.97] disabled:opacity-60">
              {save.isPending && <Loader2 className="h-4 w-4 animate-spin" />} Get weekly offers
            </button>
            <p className="mt-3 text-xs text-background/70">Saving creates legs with priced offers. A driver is only reserved once fare and payout are both accepted.</p>
          </div>
        </aside>
      </div>
    </Shell>
  );
}
