import { useState } from 'react';
import { jod } from '@/lib/campus';

const traditional = { fare: 5000, payout: 4250, operating: 1200, unpaid: 1000, driver: 2050, fee: 750, variable: 200, platform: 550 };
const campus = { fare: 4000, payout: 3600, operating: 1200, unpaid: 200, driver: 2200, fee: 400, variable: 170, platform: 230 };
const rows: [string, keyof typeof traditional][] = [
  ['Student fare', 'fare'], ['Driver payout', 'payout'], ['In-ride operating cost', 'operating'],
  ['Unpaid pickup and waiting', 'unpaid'], ['Driver contribution', 'driver'],
  ['Platform fee', 'fee'], ['Platform variable cost', 'variable'], ['Platform contribution', 'platform'],
];

function rideCount(value: string) {
  const count = Number(value);
  return Number.isFinite(count) ? Math.max(0, Math.min(10000, Math.trunc(count))) : 0;
}

export function ProposalEconomics() {
  const [prior, setPrior] = useState(8);
  const [next, setNext] = useState(20);
  const before = prior * traditional.platform;
  const after = next * campus.platform;
  const required = Math.ceil(before / campus.platform);
  return <details className="border-t border-border pt-3">
    <summary className="ops-summary">Illustrative proposal finances · 5.000 to 4.000 JOD</summary>
    <p className="mb-3 text-sm text-muted-foreground">Proposal assumptions supplied for the hackathon. These prices are separate from the current demo booking quotes and assignment results.</p>
    <div className="overflow-x-auto"><table className="ops-table" aria-label="Illustrative unit economics">
      <thead><tr><th>Per completed ride</th><th>Traditional</th><th>Campus proposal</th></tr></thead>
      <tbody>{rows.map(([label, key]) => <tr key={key}><th scope="row">{label}</th><td>{jod(traditional[key])}</td><td>{jod(campus[key])}</td></tr>)}</tbody>
    </table></div>
    <p className="mt-3 text-sm">Student fare reduction 20%. Driver contribution rises {((campus.driver / traditional.driver - 1) * 100).toFixed(1)}% per completed ride. Platform contribution falls from {jod(traditional.platform)} to {jod(campus.platform)} per ride.</p>
    <div className="mt-4 grid gap-3 sm:grid-cols-2">
      <label className="grid gap-1 text-sm font-semibold">Traditional monthly completed rides<input data-testid="prior-ride-count" type="number" min="0" max="10000" value={prior} onChange={e => setPrior(rideCount(e.target.value))} className="min-h-11 rounded-lg border border-input bg-background px-3 py-2 font-mono" /></label>
      <label className="grid gap-1 text-sm font-semibold">Campus monthly completed rides<input data-testid="new-ride-count" type="number" min="0" max="10000" value={next} onChange={e => setNext(rideCount(e.target.value))} className="min-h-11 rounded-lg border border-input bg-background px-3 py-2 font-mono" /></label>
    </div>
    <div className="mt-4 rounded-xl bg-muted p-4 text-sm" data-testid="proposal-volume-result">
      <div>Traditional {prior} rides → {jod(before)}. Campus {next} rides → {jod(after)}.</div>
      <div className="mt-1 font-semibold">Change in modelled platform contribution {after >= before ? '+' : ''}{jod(after - before)}.</div>
      <div className="mt-1">At least {required} Campus rides match the traditional contribution of {prior} rides, about {(traditional.platform / campus.platform).toFixed(2)}× the completed volume.</div>
    </div>
    <p className="mt-3 text-xs text-muted-foreground">The 0.170 JOD platform variable cost already includes expected replacement cost. Actual replacement and refund events are tracked in the demo ledger. This example excludes demand cannibalization, additional AI cost and evidence from a real pilot. At 20 rides in each case, contribution is 11.000 versus 4.600 JOD.</p>
  </details>;
}
