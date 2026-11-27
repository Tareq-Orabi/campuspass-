import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import {
  useGetOperationsDataset, useGetComparison, useGetSimulationRun, useStartComparison,
  useSaveRecommendation, useApproveRecommendation, useSetFixtureAvailability, useResetOperationsDataset,
  getGetOperationsDatasetQueryKey, getGetComparisonQueryKey, getGetSimulationRunQueryKey,
  type Analysis, type AnalysisDatasetId, type Comparison, type Metrics, type SimulationRun, type WorkspaceView,
} from '@workspace/api-client-react';
import { Panel, ErrorState, Skel } from './kit';
import { Btn } from './action-button';
import { ProposalEconomics } from './proposal-economics';
import { apiError, dayDate, hhmm, jod } from '@/lib/campus';

const selectStyle = 'rounded-lg border border-input bg-background px-3 py-2 text-sm';
const distance = (m: number) => `${(m / 1000).toLocaleString('en', { maximumFractionDigits: 3 })} km`;
const duration = (s: number) => `${(s / 60).toLocaleString('en', { maximumFractionDigits: 1 })} min`;
const metrics: [string, (v: Metrics) => string | number][] = [
  ['Requested rides', v => v.requested], ['Served', v => v.served], ['Unserved', v => v.unserved],
  ['Modelled on time / served', v => `${v.on_time} / ${v.served}`],
  ['Pickup distance', v => distance(v.pickup_metres)], ['Pickup time', v => duration(v.pickup_seconds)],
  ['Pickup cost', v => jod(v.pickup_cost_fils)], ['Driver contribution', v => jod(v.driver_contribution_fils)],
  ['Platform contribution before AI', v => jod(v.platform_contribution_fils)],
  ['Preferred matches / served with a preference', v => v.preferred_eligible_legs ? `${v.preferred_matches} / ${v.preferred_eligible_legs}` : 'No preferences'],
];

function Totals({ result }: { result: Comparison }) {
  return <div className="overflow-x-auto"><table className="ops-table" aria-label="Scenario totals">
    <thead><tr><th>Measure</th><th>Baseline</th><th>Optimized</th></tr></thead>
    <tbody>{metrics.map(([label, format]) => <tr key={label}><th>{label}</th><td>{format(result.baseline)}</td><td>{format(result.optimized)}</td></tr>)}</tbody>
  </table><p className="mt-2 text-xs text-muted-foreground">Hourly contribution is unavailable because committed working hours were not measured. Waiting time was not measured separately from pickup.</p></div>;
}

function DriverTimeline({ baseline, optimized }: { baseline: SimulationRun; optimized: SimulationRun }) {
  const [mode, setMode] = useState<'baseline' | 'optimized'>('optimized');
  const [selectedDriver, setSelectedDriver] = useState('');
  const [selectedDay, setSelectedDay] = useState('');
  const run = mode === 'baseline' ? baseline : optimized;
  const drivers = optimized.per_driver_impact;
  const driverId = drivers.some(d => d.driver_id === selectedDriver) ? selectedDriver : drivers[0]?.driver_id;
  const dates = [...new Set(run.assignments.map(row => row.pickup_at.slice(0, 10)))].sort();
  const day = dates.includes(selectedDay) ? selectedDay : dates[0];
  const rows = run.assignments.filter(row => row.driver_id === driverId && row.pickup_at.startsWith(day ?? '')).sort((a, b) => a.pickup_at.localeCompare(b.pickup_at));
  return <div className="rounded-xl border border-border p-4">
    <div className="flex flex-wrap items-center gap-3">
      <div role="tablist" aria-label="Assignment scenario" className="flex rounded-lg bg-muted p-1">
        {(['baseline', 'optimized'] as const).map(value => <button key={value} type="button" role="tab" aria-selected={mode === value} onClick={() => setMode(value)} className={mode === value ? 'rounded-md bg-primary px-3 text-sm font-semibold text-primary-foreground' : 'px-3 text-sm'}>{value === 'baseline' ? 'Baseline' : 'Optimized'}</button>)}
      </div>
      <label className="text-sm">Driver <select aria-label="Timeline driver" className={selectStyle} value={driverId ?? ''} onChange={e => setSelectedDriver(e.target.value)}>{drivers.map(d => <option key={d.driver_id} value={d.driver_id}>{d.driver_name}</option>)}</select></label>
      <label className="text-sm">Day <select aria-label="Timeline day" className={selectStyle} value={day ?? ''} onChange={e => setSelectedDay(e.target.value)}>{dates.map(date => <option key={date} value={date}>{dayDate(date + 'T12:00:00+03:00')}</option>)}</select></label>
    </div>
    <ol className="mt-4 border-l-2 border-primary/30 pl-4" aria-label="Actual assignment timeline">
      {rows.length ? rows.map(row => <li key={row.request_id} className="relative pb-4 text-sm before:absolute before:-left-[22px] before:top-1 before:h-2 before:w-2 before:rounded-full before:bg-primary"><b>{hhmm(row.pickup_at)}</b> · {row.student_name} · pickup from {row.pickup_origin} ({distance(row.pickup_distance_metres)})<span className="block text-xs text-muted-foreground">Modelled arrival {hhmm(row.end_at)} · {row.continuity_preferred ? 'preferred driver' : 'eligible driver'}</span></li>) : <li className="text-sm text-muted-foreground">No assigned rides for this driver and day.</li>}
    </ol>
    <p className="text-xs text-muted-foreground">{run.method} · solver {run.solver_status}. Synthetic travel estimates.</p>
  </div>;
}
function AuditRows({ baseline, optimized }: { baseline: SimulationRun; optimized: SimulationRun }) {
  const [request, setRequest] = useState('');
  const ids = [...new Set([...optimized.assignments.map(r => r.request_id), ...optimized.unserved.map(r => r.request_id)])].sort();
  const id = ids.includes(request) ? request : ids[0];
  return <div className="space-y-3">
    <label className="grid gap-1 text-sm font-semibold">Inspect ride
      <select className={selectStyle} value={id ?? ''} onChange={e => setRequest(e.target.value)}>{ids.map(k => <option key={k}>{k}</option>)}</select>
    </label>
    <div className="grid gap-3 sm:grid-cols-2">{[baseline, optimized].map((run, i) => {
      const r = run.assignments.find(x => x.request_id === id);
      return <div key={run.run_id} className="min-w-0 rounded-xl bg-muted p-3 text-sm">
        <b>{i ? 'Optimized' : 'Baseline'}</b>
        {r ? <><p>{r.student_name} · {r.driver_name} · {hhmm(r.pickup_at)}</p><p>Pickup from {r.pickup_origin} · {distance(r.pickup_distance_metres)} · {duration(r.pickup_duration_seconds)}</p>
          <p>Modelled arrival {hhmm(r.end_at)} · {r.continuity_preferred ? 'preferred driver' : 'eligible driver'}</p>
          <p>Daily commitments {r.daily_count_after}/{r.personal_daily_cap} · payout {jod(r.price.payout_fils)}</p>
          {r.above_target_benefit && <p>{r.above_target_benefit}</p>}</>
          : <p>{run.unserved.find(x => x.request_id === id)?.reasons.join(' · ')}</p>}
        <p className="mt-1 break-words text-xs text-muted-foreground">{run.method} · {run.solver_status}</p>
      </div>;
    })}</div>
    <DriverTimeline baseline={baseline} optimized={optimized} />
    <div className="overflow-x-auto"><table className="ops-table driver-impact" aria-label="Effect on each driver"><thead><tr><th>Driver</th><th>Rides, before / after</th><th>Pickup saving</th><th>Contribution, before / after</th></tr></thead><tbody>
      {optimized.per_driver_impact.map(o => {
        const b = baseline.per_driver_impact.find(d => d.driver_id === o.driver_id)!;
        return <tr key={o.driver_id}>
          <th scope="row">{o.driver_name}</th>
          <td data-label="Rides">{b.assigned_legs} to {o.assigned_legs}</td>
          <td data-label="Pickup saving">{jod(b.pickup_cost_fils - o.pickup_cost_fils)}</td>
          <td data-label="Contribution">{jod(b.driver_contribution_fils)} to {jod(o.driver_contribution_fils)}</td>
        </tr>;
      })}
    </tbody></table></div>
  </div>;
}

function Desk({ datasetId }: { datasetId: AnalysisDatasetId }) {
  const qc = useQueryClient();
  const dsKey = getGetOperationsDatasetQueryKey(datasetId);
  const data = useGetOperationsDataset(datasetId, { query: { queryKey: dsKey, refetchInterval: 15000 } });
  const ds = data.data;
  const [selectedId, setSelectedId] = useState('');
  const id = selectedId || ds?.latest_analysis_id || '';
  const aKey = getGetComparisonQueryKey(id);
  const analysis = useGetComparison(id, { query: { queryKey: aKey, enabled: !!id,
    refetchInterval: q => q.state.data?.status === 'running' ? 500 : false } });
  const a = analysis.data;
  const baseId = a?.baseline_id ?? '', optId = a?.optimized_id ?? '';
  const baseline = useGetSimulationRun(baseId, { query: { queryKey: getGetSimulationRunQueryKey(baseId), enabled: !!baseId, staleTime: Infinity } });
  const opt = useGetSimulationRun(optId, { query: { queryKey: getGetSimulationRunQueryKey(optId), enabled: !!optId, staleTime: Infinity } });
  const availability = useSetFixtureAvailability(), reset = useResetOperationsDataset();
  const [driverId, setDriverId] = useState(''), [resetOpen, setResetOpen] = useState(false);
  const [direct, setDirect] = useState(false), [error, setError] = useState('');
  const driver = ds?.drivers.find(d => d.id === driverId) ?? ds?.drivers[0];
  const fail = (e: unknown) => { setError(apiError(e)); void data.refetch(); };
  const update = async (v: Analysis) => {
    await data.refetch();
    qc.setQueryData(getGetComparisonQueryKey(v.analysis_id), v);
    setSelectedId(v.analysis_id);
    setError('');
  };
  const mutation = { onSuccess: update, onError: fail };
  const start = useStartComparison({ mutation }), save = useSaveRecommendation({ mutation }), approve = useApproveRecommendation({ mutation });
  const busy = start.isPending || a?.status === 'running' || save.isPending || approve.isPending;
  const updateDs = (v: WorkspaceView) => { qc.setQueryData(dsKey, v); setError(''); };
  if (data.isError) return <ErrorState message={apiError(data.error)} onRetry={() => data.refetch()} />;
  if (!ds) return <Skel className="h-28" />;
  const p = a?.pricing, rec = a?.recommendation;
  return <div className="mt-4 space-y-4">
    <div className="flex flex-wrap items-center gap-3">
      <Btn testId="button-run-comparison" busy={start.isPending || a?.status === 'running'} disabled={!!busy || ds.requested === 0}
        onClick={() => { setError(''); start.mutate({ data: { dataset_id: datasetId, direct_only: direct } }); }}>Run comparison</Btn>
      <span className="text-sm text-muted-foreground">{ds.requested} open requests · {ds.drivers.length} drivers · revision {ds.snapshot_version}</span>
    </div>
    <details><summary className="ops-summary">Fixture inputs and method</summary>
      <p className="text-sm text-muted-foreground">{ds.name} · {ds.requested} synthetic requests · {ds.drivers.length} synthetic drivers. Both methods use this frozen snapshot, accepted pay, availability, eligibility, travel matrix, arrival deadlines, personal caps and fare assumptions. The backend returns the solver method and status with each run.</p>
    </details>
    {error && <p role="alert" className="rounded-lg bg-destructive/10 p-3 text-sm text-destructive">{error}</p>}
    {analysis.isError && <ErrorState message={apiError(analysis.error)} onRetry={() => analysis.refetch()} />}
    {a?.status === 'running' && <p role="status" className="text-sm">Comparing frozen inputs… {a.trace?.at(-1)?.name.replaceAll('_', ' ')}</p>}
    {a?.error && <p role="alert" className="text-sm text-destructive">{a.error}</p>}
    {a?.status === 'completed' && a.comparison && <>
      <div className="rounded-xl border border-primary/25 bg-primary/5 p-4">
        <div className="text-sm font-semibold">Modelled pickup saving</div>
        <div className="my-1 font-mono text-3xl font-semibold text-primary" data-testid="pickup-saving">{jod(a.comparison.pickup_saving_fils)}</div>
        <p className="text-sm">{a.comparison.explanation}</p>
        <p className="mt-2 text-xs text-muted-foreground">{a.mode === 'model' ? 'Model-assisted analysis' : 'Deterministic analysis'} · {a.note}</p>
        {a.mode === 'model' && <p className="mt-2 text-sm">{a.explanation}</p>}
      </div>
      <dl className="grid grid-cols-2 gap-3 border-y border-border py-4 text-sm sm:grid-cols-4">
        <div><dt className="text-muted-foreground">Requested</dt><dd className="text-xl font-bold">{a.comparison.baseline.requested}</dd></div>
        <div><dt className="text-muted-foreground">Served</dt><dd className="text-xl font-bold">{a.comparison.optimized.served} / {a.comparison.optimized.requested}</dd></div>
        <div><dt className="text-muted-foreground">On time, modelled</dt><dd className="text-xl font-bold">{a.comparison.optimized.on_time} / {a.comparison.optimized.served}</dd></div>
        <div><dt className="text-muted-foreground">Unserved</dt><dd className="text-xl font-bold">{a.comparison.optimized.unserved}</dd></div>
      </dl>
      <details><summary className="ops-summary">Full scenario metrics</summary><Totals result={a.comparison} /></details>
      {Math.max(a.comparison.baseline.served, a.comparison.optimized.served) === 0 && <p className="text-sm text-destructive">No feasible assignment was returned for this snapshot.</p>}
      <details open={datasetId === 'micro'}><summary className="ops-summary">Assignments and driver impact</summary>
        {baseline.isError || opt.isError ? <ErrorState message={apiError(baseline.error ?? opt.error)} onRetry={() => { void baseline.refetch(); void opt.refetch(); }} />
          : baseline.data && opt.data ? <AuditRows baseline={baseline.data} optimized={opt.data} /> : <Skel className="h-20" />}
      </details>
      <div className="flex flex-wrap items-center gap-3 border-y border-border py-4">
        {!rec ? <Btn testId="button-save-recommendation" disabled={busy || !Math.max(a.comparison.baseline.served,a.comparison.optimized.served)} busy={save.isPending}
          onClick={() => save.mutate({ analysisId: id })}>Save recommendation</Btn>
          : rec.status === 'pending' ? <Btn testId="button-approve-recommendation" disabled={busy} busy={approve.isPending}
            onClick={() => approve.mutate({ analysisId: id })}>Approve recommendation</Btn>
          : <b className="text-secondary" role="status">Approved · {rec.booked_count} rides · {jod(rec.held_fils ?? 0)} held</b>}
        {rec?.status !== 'approved' && <span className="text-xs text-muted-foreground">{a.comparison.selected_run_id === a.optimized_id ? 'Optimized' : 'Baseline'} plan · {rec ? 'Pending operator approval' : 'Ready for review'} · current consent, funds and availability are checked on approval.</span>}
      </div>
      {p && <details><summary className="ops-summary">Current demo booking pricing · backend fixture</summary>
        <p className="text-sm">At an assumed {(p.commission_bps ?? 1500) / 100}% commission, a {jod(p.reference_fare_fils ?? 5000)} ride becomes {jod(p.campus_fare_fils ?? 4700)}. The student saves {p.savings_pct}% and the driver’s contribution per ride rises {p.driver_gain_pct.toFixed(1)}% under the pricing assumptions.</p>
        <p className="mt-2 text-sm">Platform contribution moves from {jod(p.before_platform_fils)} to {jod(p.after_platform_fils)} per ride. Recovering the contribution of {p.prior_rides} previous rides requires {p.required_rides} completed rides, about {p.required_growth_pct.toFixed(1)}% more volume before additional AI cost. That cost is unknown. Pickup figures above come from the separate assignment experiment.</p>
      </details>}
      <details><summary className="ops-summary">Analysis record and tool trace</summary>
        <p className="break-all font-mono text-xs">Analysis {id}<br />Dataset {ds.name} · synthetic inputs<br />Snapshot {a.snapshot_id} · v{a.snapshot_version} / settings {a.settings_version} / matrix {a.travel_matrix_version}<br />Baseline {baseId}<br />Optimized {optId}</p>
        <ol className="my-2 list-inside list-decimal break-words text-xs">{a.trace?.map((t,i) => <li key={i}>{t.name} · {t.outcome}</li>)}</ol>
      </details>
    </>}
    <details><summary className="ops-summary">Fixture controls and booked rides</summary>
      <div className="flex flex-wrap items-center gap-2">
        <select aria-label="Fixture driver" value={driver?.id ?? ''} className={selectStyle} onChange={e => setDriverId(e.target.value)}>{ds.drivers.map(d => <option value={d.id} key={d.id}>{d.name} · {d.available ? 'available' : 'unavailable'}</option>)}</select>
        {driver && <Btn testId="button-fixture-availability" tone="ghost" disabled={busy} busy={availability.isPending}
          onClick={() => availability.mutate({ datasetId, driverId: driver.id, data: { available: !driver.available, snapshot_id: ds.snapshot_id } }, { onSuccess: updateDs, onError: fail })}>{driver.available ? 'Mark unavailable' : 'Mark available'}</Btn>}
        <label className="text-sm"><input type="checkbox" checked={direct} onChange={e => setDirect(e.target.checked)} /> Direct simulation only</label>
      </div>
      <p className="my-3 text-sm">{ds.booked.length} booked rides · {jod(ds.held_fils)} held · {jod(ds.available_credit_fils)} available across fixture wallets.</p>
      {ds.booked.length > 0 && <ul className="mb-3 max-h-40 overflow-auto text-xs">{ds.booked.map(t => <li key={t.trip_id} className="py-1">{t.student} · {t.driver_name} · {t.pickup_at.slice(0,10)} {hhmm(t.pickup_at)} · {t.status} · fare {jod(t.fare_fils)}</li>)}</ul>}
      {resetOpen ? <div className="flex flex-wrap items-center gap-3 text-sm">Clear this fixture’s bookings and restore driver availability?
        <Btn testId="confirm-fixture-reset" tone="danger" busy={reset.isPending} onClick={() => reset.mutate({ datasetId, data: { confirm: 'RESET_FIXTURE' } }, { onSuccess: v => { updateDs(v); setSelectedId(''); setResetOpen(false); }, onError: fail })}>Reset fixture</Btn>
        <button onClick={() => setResetOpen(false)}>Keep fixture</button></div> :
        <Btn testId="reset-fixture" tone="ghost" disabled={busy} onClick={() => setResetOpen(true)}>Replay this fixture</Btn>}
    </details>
  </div>;
}

export function OperationsComparison() {
  const [dataset, setDataset] = useState<AnalysisDatasetId>('micro');
  return <Panel className="min-w-0">
    <div className="flex flex-wrap items-center justify-between gap-3"><h2 className="text-2xl font-bold">Assignment comparison</h2>
      <select aria-label="Comparison dataset" data-testid="dataset-selector" className={selectStyle} value={dataset} onChange={e => setDataset(e.target.value as AnalysisDatasetId)}>
        <option value="micro">Ahmed and Sara · two rides</option><option value="campus-week">Campus week · 30 students, 5 days</option>
      </select></div>
    <Desk key={dataset} datasetId={dataset} />
    <ProposalEconomics />
  </Panel>;
}
