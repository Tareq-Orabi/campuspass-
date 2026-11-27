import { useMemo, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Loader2 } from 'lucide-react';
import {
  useGetSimulationDataset, useListSimulationRuns, useResetSimulationDataset, useCreateSimulationRun,
  getGetSimulationDatasetQueryKey, getListSimulationRunsQueryKey, getGetSimulationRunQueryKey,
  type SimulationRun, type RunTotals,
} from '@workspace/api-client-react';
import { Panel, Eyebrow, Skel } from '@/components/kit';
import { Btn } from '@/components/action-button';
import { apiError, jod, hhmm, km, mins } from '@/lib/campus';
import { cn } from '@/lib/utils';

const POLL = 15000;
const short = (h?: string) => (h ? h.slice(0, 12) : '--');

export function AssignmentExperiment() {
  const qc = useQueryClient();
  const dataset = useGetSimulationDataset({ query: { queryKey: getGetSimulationDatasetQueryKey(), refetchInterval: POLL } });
  const runs = useListSimulationRuns({ query: { queryKey: getListSimulationRunsQueryKey(), refetchInterval: POLL } });
  const reset = useResetSimulationDataset();
  const create = useCreateSimulationRun();
  const [tol, setTol] = useState('120');
  const [gap, setGap] = useState(false);
  const [confirm, setConfirm] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const [step, setStep] = useState<string | null>(null);
  const [baseSel, setBaseSel] = useState<string | null>(null);
  const [optSel, setOptSel] = useState<string | null>(null);

  const list = useMemo(() => runs.data ?? [], [runs.data]);
  const isBase = (r: SimulationRun) => r.method.startsWith('baseline');
  const latestPair = useMemo(() => {
    for (const o of list.filter((r) => !isBase(r))) {
      const b = list.find((r) => isBase(r) && r.snapshot_id === o.snapshot_id && r.input_hash === o.input_hash);
      if (b) return { b: b.run_id, o: o.run_id };
    }
    return { b: list.filter(isBase).at(-1)?.run_id ?? null, o: list.filter((r) => !isBase(r)).at(-1)?.run_id ?? null };
  }, [list]);
  const base = list.find((r) => r.run_id === (baseSel ?? latestPair.b));
  const opt = list.find((r) => r.run_id === (optSel ?? latestPair.o));
  const comparable = !!base && !!opt && base.snapshot_id === opt.snapshot_id && base.input_hash === opt.input_hash;

  const refresh = () => {
    qc.invalidateQueries({ queryKey: getGetSimulationDatasetQueryKey() });
    qc.invalidateQueries({ queryKey: getListSimulationRunsQueryKey() });
  };
  const tolN = Number(tol);
  const tolOk = tol.trim() !== '' && Number.isInteger(tolN) && tolN >= 0 && tolN <= 600;

  const doReset = () => {
    setErr(null);
    reset.mutate({ data: { confirm: 'RESET_EXPERIMENT', extra_pickup_tolerance_seconds: tolN, three_hour_gap_comparison: gap } }, {
      onSuccess: () => { setConfirm(''); refresh(); },
      onError: (e) => setErr(apiError(e)),
    });
  };

  const runBoth = async () => {
    const snapshot_id = dataset.data?.snapshot_id;
    if (!snapshot_id) return;
    setErr(null);
    try {
      setStep(`baseline on ${snapshot_id}`);
      const b = await create.mutateAsync({ data: { snapshot_id, method: 'baseline', time_limit_seconds: 3 } });
      qc.setQueryData(getGetSimulationRunQueryKey(b.run_id), b);
      setStep(`optimized on ${snapshot_id}`);
      const o = await create.mutateAsync({ data: { snapshot_id, method: 'optimized', time_limit_seconds: 3 } });
      qc.setQueryData(getGetSimulationRunQueryKey(o.run_id), o);
      setBaseSel(b.run_id); setOptSel(o.run_id);
    } catch (e) { setErr(apiError(e)); } finally { setStep(null); refresh(); }
  };

  const ds = dataset.data;
  return (
    <section id="assignment-experiment" data-testid="panel-assignment-experiment" className="scroll-mt-6">
      <Panel className="rise border-2 border-dashed border-secondary/50 bg-secondary/[0.04]">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <Eyebrow className="text-secondary">Simulation archive · policy experiment</Eyebrow>
            <h2 className="mt-1 text-2xl font-extrabold tracking-tight">Nearest-driver baseline vs CP-SAT, same frozen snapshot.</h2>
            <p className="mt-1 max-w-3xl text-sm text-muted-foreground">Octagram simulated commute fixture. Each run reads an immutable snapshot and is persisted with its input hash. No wallet entries, no live bookings, no driver reservations are written. Use the main comparison panel to review and approve a fixture plan. Separate from the illustrative pricing fixture below.</p>
          </div>
          <span className="rounded-full border border-secondary/40 px-3 py-1 font-mono text-[11px] text-secondary">simulation · read-only to live data</span>
        </div>

        <div className="mt-5 grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)]">
          <div className="min-w-0 rounded-xl border border-border bg-card p-4">
            <Eyebrow>Current fixture snapshot</Eyebrow>
            {dataset.isError ? <div className="mt-2 text-sm text-destructive">{apiError(dataset.error)} <button className="underline" data-testid="button-retry-dataset" onClick={() => dataset.refetch()}>Retry</button></div>
              : !ds ? <Skel className="mt-3 h-28" /> : (
              <dl data-testid="text-snapshot" className="mt-3 grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-1 font-mono text-xs">
                <dt className="text-muted-foreground">snapshot</dt><dd className="break-all">{ds.snapshot_id}</dd>
                <dt className="text-muted-foreground">input hash</dt><dd className="break-all">{ds.input_hash}</dd>
                <dt className="text-muted-foreground">versions</dt><dd>snap v{ds.snapshot_version} · settings v{ds.settings_version} · matrix v{ds.travel_matrix_version}</dd>
                <dt className="text-muted-foreground">simulated now</dt><dd>{hhmm(ds.simulated_now)} · immutable {String(ds.immutable ?? true)}</dd>
                <dt className="text-muted-foreground">contents</dt><dd>{ds.requests.length} requests · {ds.drivers.length} drivers · {ds.travel_matrix.length} edges</dd>
                <dt className="text-muted-foreground">policy</dt><dd>tolerance {ds.settings?.extra_pickup_tolerance_seconds ?? '--'}s · 3h gap {String(ds.settings?.three_hour_gap_comparison ?? false)}</dd>
              </dl>
            )}
            <div className="mt-4 flex flex-wrap items-center gap-3">
              <Btn testId="button-run-both" tone="secondary" disabled={!ds || !!step || reset.isPending} busy={!!step} onClick={runBoth}>Run baseline then CP-SAT</Btn>
              {step && <span data-testid="text-run-step" className="font-mono text-[11px] text-muted-foreground">running {step}</span>}
            </div>
            <p className="mt-2 text-[11px] text-muted-foreground">The snapshot id is captured on click; both runs use it even if the fixture is reset meanwhile. CP-SAT time limit 3 s.</p>
          </div>

          <div className="min-w-0 rounded-xl border border-border bg-card p-4">
            <Eyebrow>New fixture revision</Eyebrow>
            <div className="mt-3 grid gap-3 sm:grid-cols-2">
              <label className="text-xs text-muted-foreground">Extra pickup tolerance (s, 0-600)
                <input data-testid="input-tolerance" type="number" min={0} max={600} value={tol} onChange={(e) => setTol(e.target.value)} className="mt-1 w-full rounded-xl border border-input bg-background px-3 py-2 font-mono text-sm text-foreground" />
              </label>
              <label className="flex items-center gap-2 self-end pb-2 text-sm">
                <input data-testid="checkbox-three-hour-gap" type="checkbox" checked={gap} onChange={(e) => setGap(e.target.checked)} className="h-4 w-4 accent-[hsl(var(--secondary))]" />Three-hour gap comparison
              </label>
            </div>
            <div className="mt-3 flex gap-2">
              <input data-testid="input-experiment-confirm" value={confirm} onChange={(e) => setConfirm(e.target.value)} placeholder="RESET_EXPERIMENT" className="min-w-0 flex-1 rounded-xl border border-input bg-background px-3 py-2 font-mono text-sm" />
              <Btn testId="button-experiment-reset" tone="ghost" disabled={confirm !== 'RESET_EXPERIMENT' || !tolOk || !!step} busy={reset.isPending} onClick={doReset}>New revision</Btn>
            </div>
            <p className="mt-2 text-[11px] text-muted-foreground">Creates a fresh snapshot revision of the experiment fixture. Historical snapshots and runs are kept; live demo data is not touched.</p>
          </div>
        </div>
        {err && <div data-testid="text-experiment-error" className="mt-3 rounded-lg border border-destructive/30 bg-destructive/10 p-2 text-sm text-destructive">{err}</div>}

        <div className="mt-5">
          <Eyebrow>Persisted runs · {list.length}</Eyebrow>
          {runs.isError ? <div className="mt-2 text-sm text-destructive">{apiError(runs.error)} <button className="underline" data-testid="button-retry-runs" onClick={() => runs.refetch()}>Retry</button></div>
            : runs.isLoading ? <Skel className="mt-3 h-24" /> : list.length === 0 ? <div className="mt-2 text-sm text-muted-foreground">No runs yet. Run both methods to compare.</div> : (
            <div className="mt-2 max-h-56 overflow-auto">
              <table className="w-full font-mono text-[11px]"><thead><tr className="text-left text-muted-foreground"><th className="py-1 font-normal">Use</th><th className="font-normal">run</th><th className="font-normal">method</th><th className="font-normal">status / solver</th><th className="font-normal">snapshot</th><th className="font-normal">hash</th><th className="font-normal">versions</th><th className="font-normal">time</th></tr></thead>
                <tbody>{list.slice().reverse().map((r) => {
                  const sel = r.run_id === base?.run_id || r.run_id === opt?.run_id;
                  return (
                    <tr key={r.run_id} data-testid={`row-run-${r.run_id}`} className={cn('border-t border-border', sel && 'bg-secondary/10')}>
                      <td className="py-1"><button data-testid={`button-select-run-${r.run_id}`} onClick={() => (isBase(r) ? setBaseSel(r.run_id) : setOptSel(r.run_id))} className="rounded-full border border-input px-2 py-0.5 hover:bg-muted">{sel ? 'shown' : 'show'}</button></td>
                      <td>{short(r.run_id)}</td><td>{r.method}</td><td>{r.status} / {r.solver_status}</td><td>{short(r.snapshot_id)}</td><td>{short(r.input_hash)}</td>
                      <td>{r.snapshot_version}/{r.settings_version}/{r.travel_matrix_version}</td><td>{r.elapsed_seconds.toFixed(2)}s</td>
                    </tr>);
                })}</tbody></table>
            </div>
          )}
        </div>

        {(base || opt) && (
          <>
            <Comparison base={base} opt={opt} comparable={comparable} />
            <div className="mt-5 grid gap-4 lg:grid-cols-2">
              <RunDetail label="Baseline" run={base} />
              <RunDetail label="Optimized" run={opt} />
            </div>
          </>
        )}
      </Panel>
    </section>
  );
}

const TOTAL_ROWS: [keyof RunTotals, string, (v: number) => string][] = [
  ['served_requests', 'Served', String], ['unserved_requests', 'Unserved', String],
  ['pickup_distance_metres', 'Pickup distance', km], ['pickup_duration_seconds', 'Pickup time', mins], ['pickup_cost_fils', 'Pickup cost', jod],
  ['fares_fils', 'Fares', jod], ['payouts_fils', 'Payouts', jod], ['driver_contribution_fils', 'Driver contribution', jod], ['platform_contribution_before_ai_fils', 'Platform contribution before AI', jod],
];

function Comparison({ base, opt, comparable }: { base?: SimulationRun; opt?: SimulationRun; comparable: boolean }) {
  if (!base || !opt) return <div className="mt-5 text-sm text-muted-foreground">Select one baseline and one optimized run to compare.</div>;
  if (!comparable) return <div data-testid="text-not-comparable" className="mt-5 rounded-lg border border-accent bg-accent/15 p-3 text-sm">Selected runs differ in snapshot or input hash, so no summary comparison is shown.</div>;
  const ids = Array.from(new Set([...base.per_driver_impact, ...opt.per_driver_impact].map((d) => d.driver_id)));
  return (
    <div className="mt-5 grid gap-4 lg:grid-cols-[1fr_1fr]">
      <div className="rounded-xl border border-border bg-card p-4">
        <Eyebrow>Totals · same snapshot {short(base.snapshot_id)}</Eyebrow>
        <table data-testid="table-totals" className="mt-2 w-full font-mono text-xs"><thead><tr className="text-left text-muted-foreground"><th className="py-1 font-normal">Metric</th><th className="font-normal">Baseline</th><th className="font-normal">Optimized</th><th className="font-normal">Delta</th></tr></thead>
          <tbody>{TOTAL_ROWS.map(([k, l, f]) => {
            const a = base.totals[k] as number, b = opt.totals[k] as number;
            return <tr key={k} className="border-t border-border"><td className="py-1.5">{l}</td><td>{f(a)}</td><td>{f(b)}</td><td className={cn(b - a < 0 && 'text-secondary')}>{f(b - a)}</td></tr>;
          })}</tbody></table>
      </div>
      <div className="rounded-xl border border-border bg-card p-4">
        <Eyebrow>Per-driver pickup savings (baseline minus optimized)</Eyebrow>
        <table data-testid="table-driver-savings" className="mt-2 w-full font-mono text-xs"><thead><tr className="text-left text-muted-foreground"><th className="py-1 font-normal">Driver</th><th className="font-normal">Baseline</th><th className="font-normal">Optimized</th><th className="font-normal">Saving</th></tr></thead>
          <tbody>{ids.map((id) => {
            const a = base.per_driver_impact.find((d) => d.driver_id === id), b = opt.per_driver_impact.find((d) => d.driver_id === id);
            const s = (a?.pickup_cost_fils ?? 0) - (b?.pickup_cost_fils ?? 0);
            return <tr key={id} data-testid={`row-saving-${id}`} className="border-t border-border"><td className="py-1.5">{a?.driver_name ?? b?.driver_name ?? id}</td><td>{jod(a?.pickup_cost_fils ?? 0)}</td><td>{jod(b?.pickup_cost_fils ?? 0)}</td><td className={cn(s > 0 && 'text-secondary', s < 0 && 'text-destructive')}>{jod(s)}</td></tr>;
          })}</tbody></table>
      </div>
    </div>
  );
}

function RunDetail({ label, run }: { label: string; run?: SimulationRun }) {
  if (!run) return <div className="rounded-xl border border-dashed border-border p-4 text-sm text-muted-foreground">No {label.toLowerCase()} run selected.</div>;
  return (
    <div data-testid={`card-run-${run.run_id}`} className="min-w-0 overflow-x-auto rounded-xl border border-border bg-card p-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <Eyebrow>{label} · {run.method}</Eyebrow>
        <span className="font-mono text-[11px] text-muted-foreground">{run.status} · solver {run.solver_status} · live unchanged {String(run.live_bookings_unchanged ?? true)}</span>
      </div>
      <div className="mt-1 break-all font-mono text-[10px] text-muted-foreground">run {run.run_id} · hash {run.input_hash} · time limit {run.time_limit_seconds}s</div>
      <div className="mt-3 space-y-2">{run.assignments.length === 0 ? <div className="text-sm text-muted-foreground">No assignments.</div> : run.assignments.map((a) => (
        <div key={a.request_id} data-testid={`row-assignment-${run.run_id}-${a.request_id}`} className="rounded-lg border border-border px-3 py-2 text-sm">
          <div className="flex justify-between gap-2"><span><b>{a.driver_name}</b> <span className="text-muted-foreground">to</span> <b>{a.student_name}</b></span><span className="font-mono text-xs">{hhmm(a.pickup_at)}</span></div>
          <div className="font-mono text-[11px] text-muted-foreground">from {a.pickup_origin} · {km(a.pickup_distance_metres)} · {mins(a.pickup_duration_seconds)} · {jod(a.pickup_cost_fils)} pickup · day {a.daily_count_after}/{a.personal_daily_cap} · soft target {a.distribution_target}{a.above_target ? ' · above target' : ''}</div>
          <div className="font-mono text-[11px] text-muted-foreground">Suitable weekly opportunities {a.suitable_weekly_opportunities} · continuity preferred {String(a.continuity_preferred)}</div>
          {a.above_target_benefit && <div className="mt-1 text-[11px] text-secondary">{a.above_target_benefit}</div>}
          {a.decision_note && <div className="text-[11px] text-muted-foreground">{a.decision_note}</div>}
        </div>))}</div>
      {run.unserved.length > 0 && <div className="mt-3"><Eyebrow className="text-destructive">Unserved</Eyebrow>{run.unserved.map((u) => (
        <div key={u.request_id} className="mt-1 font-mono text-[11px]"><b>{u.request_id}</b>: {u.reasons.join('; ')}</div>))}</div>}
      <div className="mt-3"><Eyebrow>Per-driver impact</Eyebrow>
        <table className="mt-1 w-full font-mono text-[11px]"><thead><tr className="text-left text-muted-foreground"><th className="font-normal">Driver</th><th className="font-normal">Legs</th><th className="font-normal">Pickup</th><th className="font-normal">Cost</th><th className="font-normal">Payout</th></tr></thead>
          <tbody>{run.per_driver_impact.map((d) => <tr key={d.driver_id} className="border-t border-border"><td className="py-1">{d.driver_name}</td><td>{d.assigned_legs}</td><td>{km(d.pickup_distance_metres)} / {mins(d.pickup_duration_seconds)}</td><td>{jod(d.pickup_cost_fils)}</td><td>{jod(d.payout_fils)}</td></tr>)}</tbody></table>
      </div>
      <div className="mt-3 font-mono text-[11px]">Totals: {run.totals.served_requests} served · {km(run.totals.pickup_distance_metres)} · {mins(run.totals.pickup_duration_seconds)} · {jod(run.totals.pickup_cost_fils)} pickup cost</div>
      {run.policy_notes.length > 0 && <ul className="mt-2 list-disc pl-4 text-[11px] text-muted-foreground">{run.policy_notes.map((n, i) => <li key={i}>{n}</li>)}</ul>}
    </div>
  );
}
