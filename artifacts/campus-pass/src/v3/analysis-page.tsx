import { useState } from "react";
import {
  BarChart3,
  Users,
  ShieldCheck,
  Coins,
  Route,
  Activity,
} from "lucide-react";
import { Link } from "wouter";
import { useAction, useCampus } from "./adapter";
import { Feedback, Heading, RunCard } from "./components";
import {
  DAYS,
  liveSeats,
  money,
  selectDriver,
  addMinutes,
  type RotationPolicy,
} from "./domain";
import {
  compareScenario,
  economics,
  minuteLabel,
  type ComparisonResult,
  type Scenario,
} from "./analysis";
import { ProposalEconomics } from "@/components/proposal-economics";
const scenarios: Scenario[] = [
  "Traditional",
  "Campus Private",
  "Campus Hybrid",
];
function sum(
  result: ComparisonResult,
  key:
    | "gross"
    | "payout"
    | "driverContribution"
    | "platformContribution"
    | "emptyKm"
    | "emptyMinutes"
    | "vehicleKm",
) {
  return result.runs.reduce((n, r) => n + r[key], 0);
}
export default function OperationsPage() {
  const state = useCampus();
  const { act, busy, error, notice } = useAction();
  const [results, setResults] = useState<ComparisonResult[]>(() =>
    scenarios.map((s) => compareScenario(s, state.policy)),
  );
  const [panel, setPanel] = useState("overview");
  const [scenario, setScenario] = useState<Scenario>("Campus Hybrid");
  const [day, setDay] = useState(0);
  const [driver, setDriver] = useState("all");
  const [selected, setSelected] = useState("");
  const [unavailable, setUnavailable] = useState(false);
  const [rotationResults, setRotationResults] = useState<ComparisonResult[]>(
    [],
  );
  const result = results.find((r) => r.scenario === scenario);
  const rows =
    result?.runs.filter(
      (r) => r.day === day && (driver === "all" || r.driver === Number(driver)),
    ) || [];
  const row = rows.find((r) => r.id === selected) || rows[0];
  function compare() {
    setResults(
      scenarios.map((s) =>
        compareScenario(s, state.policy, unavailable ? [0] : []),
      ),
    );
    setSelected("");
  }
  const rotationPreview = selectDriver(
    state,
    ["lina", "b", "c", "d"],
    "2026-11-29T07:25:00+03:00",
    "2026-11-29T08:15:00+03:00",
  );
  return (
    <>
      <Heading
        level={2}
        eyebrow="Mobility Intelligence"
        title="The bigger picture, made clear."
      >
        One synthetic demand set. Three strategies. Traceable costs and
        decisions.
      </Heading>
      <div className="workspace-stats operations-stats">
        <div>
          <span className="stat-icon">
            <Users size={21} />
          </span>
          <div>
            <small>Synthetic students</small>
            <b>30</b>
          </div>
        </div>
        <div>
          <span className="stat-icon">
            <Route size={21} />
          </span>
          <div>
            <small>Weekly seat requests</small>
            <b>300</b>
          </div>
        </div>
        <div>
          <span className="stat-icon">
            <Activity size={21} />
          </span>
          <div>
            <small>Comparison strategies</small>
            <b>03</b>
          </div>
        </div>
        <div>
          <span className="stat-icon">
            <ShieldCheck size={21} />
          </span>
          <div>
            <small>Rotation policy</small>
            <b className="stat-text">
              {state.policy.enabled ? "Intelligent" : "Off"}
            </b>
          </div>
        </div>
      </div>
      <nav className="workspace-tabs" aria-label="Operations sections">
        {[
          ["overview", "Overview", BarChart3],
          ["rotation", "Captain rotation", Users],
          ["recovery", "Price protection", ShieldCheck],
          ["economics", "Economics", Coins],
        ].map(([id, label, Icon]) => {
          const TabIcon = Icon as typeof BarChart3;
          return (
            <button
              key={String(id)}
              aria-pressed={panel === id}
              onClick={() => setPanel(String(id))}
            >
              <TabIcon size={18} />
              {String(label)}
            </button>
          );
        })}
      </nav>
      {panel === "overview" && (
        <div className="ops-overview">
          <div className="comparison-toolbar">
            <div>
              <span className="eyebrow">Campus week · fixture 1</span>
              <p>30 students · 10 captains · 5 days · 300 seat requests</p>
            </div>
            <button className="primary" onClick={compare}>
              Run comparison
            </button>
          </div>
          <details className="assumptions">
            <summary>Inputs, provenance & comparison rules</summary>
            <p>
              Deterministic rule-based demo heuristic, computed locally from the
              same 300 requests. Input version campus-v3-demand-1. Six daily
              runs per captain. Travel between three synthetic zones is 3, 7 or
              11 minutes, plus a five-minute buffer. In-vehicle duration is 25
              minutes plus ordered pickup stops. Shared participation is
              explicitly seeded for 24 of 30 students. Groups have at most four
              compatible passengers.
            </p>
            <p>
              Traditional and Campus Private serve individual requests. Hybrid
              groups consenting applicants in the same zone, direction and
              departure wave. All strategies retain identical demand, deadlines,
              capacities and available captains. Pricing differences are
              illustrative and appear separately from operating distance.
            </p>
            <p>
              Reported metrics describe modeled plans. Group continuity and
              observed service outcomes require a production backend.
              Forecasting, real traffic and Shared VRPTW integration remain
              future work.
            </p>
            <label className="check-field">
              <input
                type="checkbox"
                checked={unavailable}
                onChange={(e) => setUnavailable(e.target.checked)}
              />
              Captain 1 unavailable in all three comparison inputs
            </label>
            <p className="fine">
              Change inputs, then run comparison again. Existing results retain
              their original inputs.
            </p>
          </details>
          {results.length > 0 ? (
            <>
              <div
                className="comparison-chart"
                aria-label="Served seats out of 300"
              >
                {results.map((r) => (
                  <div key={r.scenario}>
                    <span>
                      {r.scenario}
                      <small className="comparison-label">Seats served</small>
                    </span>
                    <div>
                      <i
                        style={{ width: `${(300 - r.unserved.length) / 3}%` }}
                      />
                    </div>
                    <b>{300 - r.unserved.length}/300</b>
                  </div>
                ))}
              </div>
              <div className="table-scroll">
                <table className="data-table">
                  <caption>
                    Same-demand comparison · planned results · rule-based
                    heuristic
                  </caption>
                  <thead>
                    <tr>
                      <th>Measure</th>
                      {results.map((r) => (
                        <th key={r.scenario}>{r.scenario}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {[
                      [
                        "Served seats",
                        ...results.map((r) => 300 - r.unserved.length),
                      ],
                      [
                        "Unserved seats",
                        ...results.map((r) => r.unserved.length),
                      ],
                      ["Vehicle runs", ...results.map((r) => r.runs.length)],
                      [
                        "Mean seats per run",
                        ...results.map((r) =>
                          (
                            (300 - r.unserved.length) /
                            Math.max(1, r.runs.length)
                          ).toFixed(2),
                        ),
                      ],
                      [
                        "Peak seats per run",
                        ...results.map((r) =>
                          Math.max(0, ...r.runs.map((v) => v.seats.length)),
                        ),
                      ],
                      [
                        "Modeled on-time seats",
                        ...results.map(
                          (r) =>
                            `${r.runs.flatMap((v) => v.seats.filter((s) => v.end <= s.deadline)).length}/${300 - r.unserved.length}`,
                        ),
                      ],
                      [
                        "Unpaid travel (km)",
                        ...results.map((r) => sum(r, "emptyKm").toFixed(1)),
                      ],
                      [
                        "Unpaid travel (minutes)",
                        ...results.map((r) => sum(r, "emptyMinutes")),
                      ],
                      [
                        "Vehicle distance (km)",
                        ...results.map((r) => sum(r, "vehicleKm").toFixed(1)),
                      ],
                      [
                        "Pair repeats / served seats",
                        ...results.map(
                          (r) => `${r.repeatPairs}/${300 - r.unserved.length}`,
                        ),
                      ],
                      [
                        "Rotation exceptions (runs)",
                        ...results.map((r) => r.exceptions),
                      ],
                      [
                        "Gross fares",
                        ...results.map((r) => money(sum(r, "gross"))),
                      ],
                      [
                        "Driver payouts",
                        ...results.map((r) => money(sum(r, "payout"))),
                      ],
                      [
                        "Driver contribution",
                        ...results.map((r) =>
                          money(sum(r, "driverContribution")),
                        ),
                      ],
                      [
                        "Platform contribution",
                        ...results.map((r) =>
                          money(sum(r, "platformContribution")),
                        ),
                      ],
                    ].map(([label, ...values]) => (
                      <tr key={String(label)}>
                        <th scope="row">{label}</th>
                        {values.map((v, i) => (
                          <td key={i}>{v}</td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <div className="route-inspector">
                <div className="inspector-controls">
                  <label className="field">
                    Strategy
                    <select
                      value={scenario}
                      onChange={(e) => setScenario(e.target.value as Scenario)}
                    >
                      {scenarios.map((s) => (
                        <option key={s}>{s}</option>
                      ))}
                    </select>
                  </label>
                  <label className="field">
                    Day
                    <select
                      value={day}
                      onChange={(e) => setDay(Number(e.target.value))}
                    >
                      {DAYS.map((d, i) => (
                        <option key={d} value={i}>
                          {d}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="field">
                    Captain
                    <select
                      value={driver}
                      onChange={(e) => setDriver(e.target.value)}
                    >
                      <option value="all">All captains</option>
                      {Array.from({ length: 10 }, (_, i) => (
                        <option key={i} value={i}>
                          Captain {i + 1}
                        </option>
                      ))}
                    </select>
                  </label>
                </div>
                <div className="inspector-split">
                  <div className="route-options">
                    {rows.length === 0 && <p>No routes for these filters.</p>}
                    {rows.map((r) => (
                      <button
                        key={r.id}
                        aria-pressed={row?.id === r.id}
                        onClick={() => setSelected(r.id)}
                      >
                        <b>
                          {minuteLabel(r.pickup)} · {r.direction}
                        </b>
                        <span>
                          Captain {r.driver + 1} · {r.seats.length} seats ·{" "}
                          {money(r.gross)}
                        </span>
                      </button>
                    ))}
                  </div>
                  {row && (
                    <div className="route-detail">
                      <h3>
                        {row.seats.length > 1
                          ? "Shared route"
                          : "Individual route"}{" "}
                        · Captain {row.driver + 1}
                      </h3>
                      <ol className="stop-list">
                        {row.seats.map((s, i) => (
                          <li key={s.id}>
                            <time>{minuteLabel(s.pickup)}</time>
                            <div>
                              <b>
                                Meeting point {s.zone + 1} · Student{" "}
                                {s.student + 1}
                              </b>
                              <small>
                                {i + 1} on board · deadline{" "}
                                {minuteLabel(s.deadline)}
                              </small>
                            </div>
                          </li>
                        ))}
                        <li>
                          <time>{minuteLabel(row.end)}</time>
                          <div>
                            <b>
                              {row.direction === "Outbound"
                                ? "Campus"
                                : "Return meeting area"}
                            </b>
                            <small>All passengers alight · 0 on board</small>
                          </div>
                        </li>
                      </ol>
                      <h4>Why this assignment?</h4>
                      <p>{row.reason}</p>
                      <p>
                        Accepted synthetic payout {money(row.payout)} ·
                        contribution {money(row.driverContribution)}.
                      </p>
                      <p className="fine">
                        Driver/student repeat pairs {row.repeats}/
                        {row.seats.length}. Includes planned exposure in earlier
                        fixture runs.
                      </p>
                    </div>
                  )}
                </div>
              </div>
            </>
          ) : (
            <div className="empty-state">
              Run the comparison to calculate routes and reconcile all 300
              requests.
            </div>
          )}
        </div>
      )}
      {panel === "rotation" && (
        <section className="ops-section">
          <Heading
            level={2}
            eyebrow="Proposed soft preference"
            title="A fresh match, thoughtfully made."
          />
          <div className="rotation-controls">
            <label className="field">
              Policy
              <select
                value={state.policy.enabled ? "on" : "off"}
                onChange={(e) =>
                  act({
                    type: "policy",
                    policy: {
                      ...state.policy,
                      enabled: e.target.value === "on",
                    },
                  })
                }
              >
                <option value="on">Intelligent</option>
                <option value="off">Off</option>
              </select>
            </label>
            <label className="field">
              Cooldown calendar days
              <input
                type="number"
                min="1"
                max="30"
                value={state.policy.cooldownDays}
                onChange={(e) =>
                  act({
                    type: "policy",
                    policy: {
                      ...state.policy,
                      cooldownDays: Number(e.target.value),
                    },
                  })
                }
              />
            </label>
            <label className="field">
              Extra pickup minutes
              <input
                type="number"
                min="0"
                max="30"
                value={state.policy.maxMinutes}
                onChange={(e) =>
                  act({
                    type: "policy",
                    policy: {
                      ...state.policy,
                      maxMinutes: Number(e.target.value),
                    },
                  })
                }
              />
            </label>
            <label className="field">
              Extra pickup cost (fils)
              <input
                type="number"
                min="0"
                value={state.policy.maxCost}
                onChange={(e) =>
                  act({
                    type: "policy",
                    policy: {
                      ...state.policy,
                      maxCost: Number(e.target.value),
                    },
                  })
                }
              />
            </label>
          </div>
          <p className="fine">
            Applies to future matching or explicit rematches. Asia/Amman
            calendar-day difference from completed runs, plus planned pair
            exposures. Hard arrival, availability, capacity and consent
            constraints take priority.
          </p>
          <div className="rotation-preview">
            <b>Next four-seat fixture preview</b>
            <p>
              {state.drivers.find((d) => d.id === rotationPreview.selected)
                ?.name || "Unserved"}{" "}
              · {rotationPreview.reason}
            </p>
            <p className="fine">
              Candidates{" "}
              {rotationPreview.candidates
                .map((id) => state.drivers.find((d) => d.id === id)?.name)
                .join(", ") || "none"}{" "}
              · repeated pairs {rotationPreview.repeats}/4 · extra{" "}
              {rotationPreview.deltaMinutes} minutes /{" "}
              {money(rotationPreview.deltaCost)}.
            </p>
            <div className="actions">
              {state.drivers.map((d) => (
                <label className="check-field" key={d.id}>
                  <input
                    type="checkbox"
                    checked={d.available}
                    disabled={busy}
                    onChange={(e) =>
                      act({
                        type: "availability",
                        driverId: d.id,
                        available: e.target.checked,
                      })
                    }
                  />
                  {d.name} available
                </label>
              ))}
            </div>
            <p className="fine">
              Ahmad drove the four fixture students on 26 November. Disable Omar
              and Nour before creating a plan to exercise the documented
              exception. Disable all three for an unserved match.
            </p>
          </div>
          <button
            className="secondary"
            onClick={() =>
              setRotationResults(
                [false, true].map((enabled) =>
                  compareScenario(
                    "Campus Hybrid",
                    { ...state.policy, enabled },
                    unavailable ? [0] : [],
                  ),
                ),
              )
            }
          >
            Compare rotation on / off
          </button>
          {rotationResults.length > 0 && (
            <div className="table-scroll">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Policy</th>
                    <th>Served seats</th>
                    <th>Repeat pairs / served seats</th>
                    <th>Unpaid km</th>
                    <th>Contribution</th>
                    <th>Exceptions</th>
                  </tr>
                </thead>
                <tbody>
                  {rotationResults.map((r) => (
                    <tr key={String(r.policy.enabled)}>
                      <th>{r.policy.enabled ? "Intelligent" : "Off"}</th>
                      <td>{300 - r.unserved.length}</td>
                      <td>
                        {r.repeatPairs}/{300 - r.unserved.length}
                      </td>
                      <td>{sum(r, "emptyKm")}</td>
                      <td>{money(sum(r, "platformContribution"))}</td>
                      <td>{r.exceptions}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <Feedback error={error} notice={notice} />
        </section>
      )}
      {panel === "recovery" && (
        <section className="ops-section">
          <Heading
            level={2}
            eyebrow="Connected student fixture"
            title="When plans change, protect the ride."
          />
          <p>
            These controls mutate the same bookings shown to Lina and her
            captain.
          </p>
          {state.runs.length === 0 ? (
            <Link className="secondary" href="/student/plan">
              Create a student plan
            </Link>
          ) : (
            state.runs.map((run) => (
              <details key={run.id} className="scenario-run">
                <summary>
                  {DAYS[run.day]} {run.direction} · {run.id} · {run.status}
                </summary>
                <RunCard run={run} operator />
                <div className="risk-line">
                  <span>
                    Remaining vehicle fares{" "}
                    {money(
                      liveSeats(run).reduce((n, s) => n + s.offer.fare, 0),
                    )}
                  </span>
                  <span>Committed payout {money(run.payout)}</span>
                  <b>
                    Contribution{" "}
                    {money(
                      liveSeats(run).reduce((n, s) => n + s.offer.fare, 0) -
                        run.payout -
                        run.platformCost,
                    )}
                  </b>
                </div>
                <div className="actions">
                  {run.mode === "SHARED" &&
                    liveSeats(run).length === 3 &&
                    ["offered", "accepted"].includes(run.status) && (
                      <button
                        className="secondary"
                        disabled={busy}
                        onClick={() =>
                          act(
                            { type: "addSeat", runId: run.id },
                            "Fourth seat accepted. Lower fares recorded and excess holds released.",
                          )
                        }
                      >
                        Add compatible fourth seat & lower fares
                      </button>
                    )}
                  {liveSeats(run)
                    .filter(
                      (s) =>
                        !s.mine &&
                        !["completed", "dispatched"].includes(s.status),
                    )
                    .map((s) => (
                      <button
                        className="secondary"
                        key={s.id}
                        disabled={busy}
                        onClick={() =>
                          act(
                            { type: "cancel", seatId: s.id },
                            "Passenger cancelled. Remaining accepted fares stay locked.",
                          )
                        }
                      >
                        Cancel seat {s.studentId.toUpperCase()}
                      </button>
                    ))}
                  {["replacement", "offered"].includes(run.status) && (
                    <button
                      className="primary"
                      disabled={busy}
                      onClick={() => act({ type: "rematch", runId: run.id })}
                    >
                      Attempt eligible rematch
                    </button>
                  )}
                  {!["dispatched", "completed", "unfulfilled"].includes(
                    run.status,
                  ) && (
                    <button
                      className="danger-link"
                      disabled={busy}
                      onClick={() => act({ type: "fail", runId: run.id })}
                    >
                      Simulate no acceptable replacement
                    </button>
                  )}
                </div>
                <p className="fine">
                  {run.rotation.reason} Extra pickup {run.rotation.deltaMinutes}{" "}
                  min / {money(run.rotation.deltaCost)}.{" "}
                  {run.rotation.exception
                    ? "Documented rotation exception."
                    : ""}
                </p>
              </details>
            ))
          )}
        </section>
      )}
      {panel === "economics" && <EconomicsLab />}
      <section className="ops-section audit-section">
        <details>
          <summary>Wallet and event audit</summary>
          <div className="table-scroll">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Transaction</th>
                  <th>Seat / account</th>
                  <th>Type</th>
                  <th>Amount</th>
                  <th>Reference</th>
                </tr>
              </thead>
              <tbody>
                {state.ledger.map((e) => (
                  <tr key={e.id}>
                    <td>{e.id}</td>
                    <td>{e.seatId || e.studentId}</td>
                    <td>{e.type}</td>
                    <td>{money(e.amount)}</td>
                    <td>{e.key}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p>
            Captured{" "}
            {money(
              state.ledger
                .filter((e) => e.type === "CAPTURE")
                .reduce((n, e) => n + e.amount, 0),
            )}{" "}
            · refunds{" "}
            {money(
              state.ledger
                .filter((e) => e.type === "REFUND")
                .reduce((n, e) => n + e.amount, 0),
            )}{" "}
            · paid to captains{" "}
            {money(state.payouts.reduce((n, p) => n + p.amount, 0))}.
          </p>
          <p className="fine">
            Top-ups are funded credit liabilities. Original Private variable
            cost includes expected replacement cost. No additional realized
            replacement charge is invented in this fixture.
          </p>
          {state.audit.slice(-15).map((e, i) => (
            <p className="fine" key={i}>
              {e.at} · {e.text}
            </p>
          ))}
        </details>
      </section>
    </>
  );
}
function EconomicsLab() {
  const [seats, setSeats] = useState(4);
  const [commission, setCommission] = useState(15);
  const [cost, setCost] = useState(2500);
  const [variable, setVariable] = useState(350);
  const [minutes, setMinutes] = useState(45);
  const [runs, setRuns] = useState(20);
  const [migrated, setMigrated] = useState(50);
  const result = economics(seats, commission, cost, variable, minutes);
  const passengers = runs * seats;
  const existing = Math.round((passengers * migrated) / 100);
  const total = runs * result.platform;
  const previous = existing * 550;
  return (
    <section className="ops-section economics-lab">
      <Heading
        level={2}
        eyebrow="Illustrative financial lab"
        title="Good journeys need sound numbers."
      >
        Per-run assumptions and the same passenger demand. Every value is
        hypothetical.
      </Heading>
      <div className="economics-controls">
        {[
          ["Shared seats", seats, setSeats, 2, 4, 1],
          ["Commission (%)", commission, setCommission, 0, 100, 1],
          ["Driver operating cost (fils/run)", cost, setCost, 0, 30000, 50],
          [
            "Platform variable cost (fils/run)",
            variable,
            setVariable,
            0,
            30000,
            10,
          ],
          ["Committed time (minutes/run)", minutes, setMinutes, 1, 300, 1],
          ["Completed shared runs/month", runs, setRuns, 0, 10000, 1],
          ["Existing-demand share (%)", migrated, setMigrated, 0, 100, 1],
        ].map(([label, value, set, min, max, step]) => (
          <label className="field" key={String(label)}>
            {String(label)}
            <input
              type="number"
              min={Number(min)}
              max={Number(max)}
              step={Number(step)}
              value={Number(value)}
              onChange={(e) =>
                (set as (n: number) => void)(
                  Math.max(
                    Number(min),
                    Math.min(
                      Number(max),
                      Math.round(Number(e.target.value) || 0),
                    ),
                  ),
                )
              }
            />
          </label>
        ))}
      </div>
      <div className="table-scroll">
        <table className="data-table">
          <caption>Per vehicle run · JOD</caption>
          <thead>
            <tr>
              <th>Measure</th>
              <th>Traditional individual</th>
              <th>Campus Private</th>
              <th>Shared · {seats} seats</th>
            </tr>
          </thead>
          <tbody>
            {[
              ["Student fare", 5000, 4000, result.gross / seats],
              ["Vehicle gross fare", 5000, 4000, result.gross],
              ["Platform fee", 750, 400, result.fee],
              ["Driver payout", 4250, 3600, result.payout],
              ["Driver operating + unpaid cost", 2200, 1400, cost],
              ["Driver contribution", 2050, 2200, result.driver],
              ["Platform variable cost", 200, 170, variable],
              ["Platform contribution", 550, 230, result.platform],
            ].map(([label, ...v]) => (
              <tr key={String(label)}>
                <th>{label}</th>
                {v.map((n, i) => (
                  <td key={i}>{money(Number(n))}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="financial-result">
        <div>
          <span>Same {seats} passenger trips</span>
          <h3>
            {money(550 * seats)} / {money(result.platform)}
          </h3>
          <p>Traditional contribution / one Shared run</p>
        </div>
        <div>
          <span>Shared contribution per passenger</span>
          <h3>{money(Math.round(result.platform / seats))}</h3>
          <p>
            Driver contribution per committed hour{" "}
            {money(Math.round(result.hourly || 0))}
          </p>
        </div>
      </div>
      <p
        className={`feedback ${result.platform < 100 || result.driver < 500 ? "error" : "success"}`}
      >
        {result.platform < 100 || result.driver < 500
          ? "Unviable under illustrative minimums of 0.100 JOD platform and 0.500 JOD driver contribution."
          : "Meets illustrative contribution minimums. Arrival, capacity and consent still require separate checks."}
      </p>
      <div className="monthly-result">
        <h3>Monthly demand scenario</h3>
        <p>
          {runs} completed Shared runs × {seats} seats ={" "}
          <b>{passengers} passenger trips</b>. {existing} migrate from existing
          Traditional demand. {passengers - existing} are assumed incremental.
        </p>
        <p>
          Previous contribution on migrating demand <b>{money(previous)}</b>.
          Modeled Shared contribution <b>{money(total)}</b>. Change{" "}
          <b>{money(total - previous)}</b>.
        </p>
        <p>
          {result.platform > 0
            ? `At least ${Math.ceil(previous / result.platform)} Shared runs match that previous contribution.`
            : "Positive contribution break-even is unavailable with a nonpositive per-run contribution."}
        </p>
      </div>
      <details>
        <summary>Why price changes & model limits</summary>
        <p>
          More compatible confirmed passengers can spread vehicle costs. Longer
          routes, partial occupancy and unpaid travel can remove the modeled
          benefit. Accepted seat prices remain locked in the lifecycle demo.
          Changing this lab updates assumptions only.
        </p>
        <p>
          Shared variable cost is a new illustrative 0.350 JOD/run default.
          Original Private variable cost includes expected replacement cost.
          These values exclude fixed costs, tax and unknown AI cost. Demand
          migration is an assumption, and incremental demand needs pilot
          evidence.
        </p>
      </details>
      <ProposalEconomics />
    </section>
  );
}
