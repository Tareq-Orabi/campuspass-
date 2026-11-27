import { AIAdvisor } from "./ai-advisor";
import { JourneyMap } from "./ride-experience";
import { LIVE } from "./account";
import { LiveOperations, AssignCaptain } from "./live-operations";
import { lazy, Suspense, useEffect, useState } from "react";
import { Activity, CarFront, Clock3, Route, Search } from "lucide-react";
import { adapter, useAction, useCampus } from "./adapter";
import { Feedback, Heading, Modal, RunCard } from "./components";
import {
  addMinutes,
  checkpoint,
  confirmationWindow,
  date,
  liveSeats,
  money,
  time,
  type VehicleRun,
} from "./domain";
const Analysis = lazy(() => import("./analysis-page"));
export default function OperationsPage() {
  const state = useCampus(),
    { act, busy, error, notice } = useAction();
  const [panel, setPanel] = useState("routes"),
    [query, setQuery] = useState(""),
    [status, setStatus] = useState("all"),
    [driver, setDriver] = useState("all"),
    [mode, setMode] = useState("all"),
    [page, setPage] = useState(0),
    [sort, setSort] = useState<"soonest" | "latest">("soonest"),
    [selected, setSelected] = useState("");
  const rows = state.runs
    .filter(
      (r) =>
        (status === "all" || r.status === status) &&
        (driver === "all" || r.driverId === driver) &&
        (mode === "all" || r.mode === mode) &&
        `${r.id} ${r.direction} ${r.stops.map((s) => s.label).join(" ")}`
          .toLowerCase()
          .includes(query.toLowerCase()),
    )
    .sort(
      (a, b) =>
        (Date.parse(a.starts) - Date.parse(b.starts)) *
        (sort === "soonest" ? 1 : -1),
    );
  useEffect(() => {
    if (!selected) return;
    requestAnimationFrame(() => {
      const review = document.getElementById("journey-review");
      review?.focus({ preventScroll: true });
      review?.scrollIntoView({
        block: "start",
        behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches
          ? "instant"
          : "smooth",
      });
    });
  }, [selected]);
  const pageCount = Math.max(1, Math.ceil(rows.length / 10)),
    currentPage = Math.min(page, pageCount - 1),
    shown = rows.slice(currentPage * 10, currentPage * 10 + 10);
  const run = state.runs.find((r) => r.id === selected);
  const attention =
    state.runs.filter(
      (r) => r.status === "replacement" || r.status === "unfulfilled",
    ).length + state.unserved.length;
  return (
    <>
      <Heading eyebrow="OPERATIONS" title="A calmer view of every journey.">
        Live bookings, captain availability and the exceptions that need you.
      </Heading>
      <div className="workspace-stats">
        <div>
          <span className="stat-icon">
            <Route />
          </span>
          <div>
            <small>Scheduled routes</small>
            <b>
              {
                state.runs.filter(
                  (r) => !["completed", "unfulfilled"].includes(r.status),
                ).length
              }
            </b>
          </div>
        </div>
        <div>
          <span className="stat-icon">
            <CarFront />
          </span>
          <div>
            <small>Available captains</small>
            <b>
              {state.drivers.filter((d) => d.available && d.eligible).length}
            </b>
          </div>
        </div>
        <div>
          <span className="stat-icon">
            <Activity />
          </span>
          <div>
            <small>Needs attention</small>
            <b>{attention}</b>
          </div>
        </div>
        <div>
          <span className="stat-icon">
            <Clock3 />
          </span>
          <div>
            <small>
              {state.clockMode === "test" ? "Test clock" : "Amman time"}
            </small>
            <b className="stat-text">
              {date(state.now)} · {time(state.now)}
            </b>
          </div>
        </div>
      </div>
      {LIVE && (
        <>
          <LiveOperations />
          <details className="operations-advisor">
            <summary>Campus AI · compare eligible ride options</summary>
            <AIAdvisor />
          </details>
        </>
      )}
      <div className="segments filters">
        {[
          ["routes", "Journeys"],
          ["captains", "Captains"],
          ["testing", "Test scenarios"],
          ["analysis", "Planning models"],
        ]
          .filter(([key]) => !LIVE || !["testing", "analysis"].includes(key))
          .map(([key, label]) => (
            <button
              key={key}
              aria-pressed={panel === key}
              onClick={() => setPanel(key)}
            >
              {label}
            </button>
          ))}
      </div>
      <Feedback error={error} notice={notice} />
      {panel === "routes" && (
        <>
          <div className="table-toolbar">
            <label className="field">
              Find a journey
              <input
                type="search"
                placeholder="Route or meeting point"
                value={query}
                onChange={(e) => {
                  setQuery(e.target.value);
                  setPage(0);
                }}
              />
            </label>
            <label className="field">
              Status
              <select
                value={status}
                onChange={(e) => {
                  setStatus(e.target.value);
                  setPage(0);
                }}
              >
                {[
                  "all",
                  "offered",
                  "accepted",
                  "replacement",
                  "dispatched",
                  "completed",
                  "unfulfilled",
                ].map((s) => (
                  <option value={s} key={s}>
                    {s === "all" ? "All statuses" : s}
                  </option>
                ))}
              </select>
            </label>
            <label className="field">
              Captain
              <select
                value={driver}
                onChange={(e) => {
                  setDriver(e.target.value);
                  setPage(0);
                }}
              >
                <option value="all">All captains</option>
                {state.drivers.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="field">
              Ride
              <select
                value={mode}
                onChange={(e) => {
                  setMode(e.target.value);
                  setPage(0);
                }}
              >
                <option value="all">All rides</option>
                <option value="SHARED">Shared</option>
                <option value="PRIVATE">Private</option>
              </select>
            </label>
          </div>
          <div className="table-card">
            <div className="operations-mobile">
              <div className="mobile-table-heading">
                <span>{rows.length} matching journeys</span>
                <button
                  className="quiet"
                  onClick={() =>
                    setSort(sort === "soonest" ? "latest" : "soonest")
                  }
                >
                  {sort === "soonest" ? "Soonest first" : "Latest first"}
                </button>
              </div>
              {shown.map((r) => {
                const seats = liveSeats(r);
                return (
                  <article
                    key={r.id}
                    className="mobile-journey"
                    data-selected={selected === r.id}
                  >
                    <div>
                      <b>
                        {date(r.starts)} · {time(r.starts)}
                      </b>
                      <span className={`status status-${r.status}`}>
                        {r.status}
                      </span>
                    </div>
                    <h3>
                      {r.direction === "Outbound" ? "To campus" : "From campus"}{" "}
                      <small>
                        · {r.mode === "SHARED" ? "Shared" : "Private"}
                      </small>
                    </h3>
                    <p>
                      {state.drivers.find((d) => d.id === r.driverId)?.name} ·{" "}
                      {r.driverAccepted
                        ? "Captain accepted"
                        : "Captain pending"}
                    </p>
                    <div className="mobile-journey-readiness">
                      <span>
                        {r.confirmationPolicy === "departure"
                          ? "Same-day return"
                          : `${seats.filter((s) => s.evening).length}/${seats.length} night checks`}
                      </span>
                      <span>
                        {seats.filter((s) => s.final).length}/{seats.length}{" "}
                        ready
                      </span>
                    </div>
                    <div>
                      <b>
                        {money(
                          liveSeats(r).reduce(
                            (total, seat) => total + seat.offer.fare,
                            0,
                          ),
                        )}
                      </b>
                      <button
                        className="secondary"
                        onClick={() =>
                          setSelected(selected === r.id ? "" : r.id)
                        }
                        aria-expanded={selected === r.id}
                        aria-label={`Review ${date(r.starts)} ${time(r.starts)} ${r.direction}`}
                      >
                        {selected === r.id ? "Close" : "Review journey"}
                      </button>
                    </div>
                  </article>
                );
              })}
            </div>
            <div className="table-scroll operations-desktop">
              <table className="data-table operations-table">
                <caption>
                  {rows.length} matching journeys · updated automatically
                </caption>
                <thead>
                  <tr>
                    <th
                      aria-sort={
                        sort === "soonest" ? "ascending" : "descending"
                      }
                    >
                      <button
                        onClick={() =>
                          setSort(sort === "soonest" ? "latest" : "soonest")
                        }
                      >
                        Pickup {sort === "soonest" ? "↑" : "↓"}
                      </button>
                    </th>
                    <th>Journey</th>
                    <th>Captain</th>
                    <th>Readiness</th>
                    <th>Status</th>
                    <th>Active fares</th>
                    <th>
                      <span className="sr-only">Details</span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {shown.map((r) => {
                    const seats = liveSeats(r);
                    return (
                      <tr key={r.id} data-selected={selected === r.id}>
                        <td>
                          <b>{time(r.starts)}</b>
                          <small>{date(r.starts)}</small>
                        </td>
                        <td>
                          <b>
                            {r.direction === "Outbound"
                              ? "To campus"
                              : "From campus"}
                          </b>
                          <small>
                            {r.mode === "SHARED" ? "Shared" : "Private"} ·{" "}
                            {seats.length}{" "}
                            {seats.length === 1 ? "passenger" : "passengers"}
                          </small>
                        </td>
                        <td>
                          {state.drivers.find((d) => d.id === r.driverId)?.name}
                          <small>
                            {r.driverAccepted ? "Accepted" : "Pending"}
                          </small>
                        </td>
                        <td>
                          <span>
                            {r.confirmationPolicy === "departure"
                              ? "Same-day return"
                              : `${seats.filter((s) => s.evening).length}/${seats.length} night`}
                          </span>
                          <small>
                            {seats.filter((s) => s.final).length}/{seats.length}{" "}
                            ready
                          </small>
                        </td>
                        <td>
                          <span className={`status status-${r.status}`}>
                            {r.status}
                          </span>
                        </td>
                        <td>
                          {money(
                            liveSeats(r).reduce(
                              (total, seat) => total + seat.offer.fare,
                              0,
                            ),
                          )}
                          <small>
                            {r.mode === "PRIVATE"
                              ? state.payments.find((p) => p.runId === r.id)
                                  ?.status || "Per ride"
                              : "Total for active seats"}
                          </small>
                        </td>
                        <td>
                          <button
                            className="quiet"
                            onClick={() =>
                              setSelected(selected === r.id ? "" : r.id)
                            }
                            aria-expanded={selected === r.id}
                            aria-label={`Review ${date(r.starts)} ${time(r.starts)} ${r.direction}`}
                          >
                            {selected === r.id ? "Close" : "Review"}
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            {!rows.length && (
              <div className="empty-state">
                <Search />
                <h3>No matching journeys.</h3>
                <p>New student plans appear here automatically.</p>
              </div>
            )}
            <div className="table-pagination">
              <span>
                {rows.length ? currentPage * 10 + 1 : 0}–
                {Math.min((currentPage + 1) * 10, rows.length)} of {rows.length}
              </span>
              <div>
                <button
                  className="quiet"
                  disabled={currentPage === 0}
                  onClick={() => setPage(currentPage - 1)}
                >
                  Previous
                </button>
                <span>
                  Page {currentPage + 1} of {pageCount}
                </span>
                <button
                  className="quiet"
                  disabled={currentPage >= pageCount - 1}
                  onClick={() => setPage(currentPage + 1)}
                >
                  Next
                </button>
              </div>
            </div>
          </div>
          {run && (
            <section
              id="journey-review"
              tabIndex={-1}
              className="ops-route-detail"
              aria-label="Journey review"
            >
              <div className="section-title">
                <h2>Journey review</h2>
                <button className="quiet" onClick={() => setSelected("")}>
                  Close review
                </button>
              </div>
              <JourneyMap run={run} />
              <RunCard run={run} operator />
              <div className="actions">
                {["offered", "accepted", "replacement"].includes(
                  run.status,
                ) && (
                  <>
                    {LIVE ? (
                      <AssignCaptain run={run} />
                    ) : (
                      <button
                        className="secondary"
                        disabled={busy}
                        onClick={() =>
                          act(
                            { type: "rematch", runId: run.id },
                            "Replacement captain proposed. Acceptance is required.",
                          )
                        }
                      >
                        Find replacement captain
                      </button>
                    )}
                    <button
                      className="danger-link"
                      disabled={busy}
                      onClick={() =>
                        act(
                          { type: "fail", runId: run.id },
                          "Journey closed. Unused reservations released.",
                        )
                      }
                    >
                      Mark unable to serve
                    </button>
                  </>
                )}
              </div>
              <details>
                <summary>Assignment explanation</summary>
                <p>{run.rotation.reason}</p>
                {run.notices.map((n, i) => (
                  <p className="fine" key={i}>
                    {n}
                  </p>
                ))}
              </details>
            </section>
          )}
          {state.unserved.length > 0 && (
            <section className="unserved">
              <h2>Journeys without a match</h2>
              {state.unserved.map((s) => (
                <div key={s.id}>
                  <b>
                    {s.serviceDate} · {s.direction}
                  </b>
                  <p>{s.reason}</p>
                </div>
              ))}
            </section>
          )}
        </>
      )}
      {panel === "captains" && (
        <div className="table-card table-scroll">
          <table className="data-table">
            <caption>Fleet availability and current assignments</caption>
            <thead>
              <tr>
                <th>Captain</th>
                <th>Vehicle</th>
                <th>Active routes</th>
                <th>Recorded earnings</th>
                <th>Availability</th>
              </tr>
            </thead>
            <tbody>
              {state.drivers.map((d) => (
                <tr key={d.id}>
                  <th>{d.name}</th>
                  <td>
                    {d.plate}
                    <small>{d.capacity} passenger seats</small>
                  </td>
                  <td>
                    {
                      state.runs.filter(
                        (r) =>
                          r.driverId === d.id &&
                          !["completed", "unfulfilled"].includes(r.status),
                      ).length
                    }
                  </td>
                  <td>
                    {money(
                      state.payouts
                        .filter((p) => p.driverId === d.id)
                        .reduce((n, p) => n + p.amount, 0),
                    )}
                  </td>
                  <td>
                    <label className="check-field">
                      <input
                        type="checkbox"
                        checked={d.available}
                        disabled={
                          busy ||
                          state.runs.some(
                            (r) =>
                              r.driverId === d.id && r.status === "dispatched",
                          )
                        }
                        onChange={(e) =>
                          act({
                            type: "availability",
                            driverId: d.id,
                            available: e.target.checked,
                          })
                        }
                      />
                      {d.available ? "Available" : "Unavailable"}
                    </label>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {panel === "testing" && <TestPanel />}
      {panel === "analysis" && (
        <Suspense fallback={<p>Loading planning models…</p>}>
          <p className="feedback warning">
            Illustrative planning models use synthetic demand. Daily bookings
            are in Journeys.
          </p>
          <Analysis />
        </Suspense>
      )}
    </>
  );
}
function TestPanel() {
  const state = useCampus(),
    { act, busy, error, notice } = useAction();
  const [selected, setSelected] = useState(""),
    [resetError, setResetError] = useState("");
  const run =
    state.runs.find((r) => r.id === selected) ||
    state.runs.find((r) => !["completed", "unfulfilled"].includes(r.status)) ||
    state.runs[0];
  return (
    <section className="test-panel">
      <Heading
        level={2}
        eyebrow="SANDBOX ONLY"
        title="Test the moments that matter."
      >
        These controls change the shared test clock and synthetic passenger
        responses. They do not send notifications or take real payments.
      </Heading>
      <div className="soft-note">
        <Clock3 />
        <p>
          {state.clockMode === "test"
            ? "Test time is paused between checkpoints."
            : "The server is following real time."}{" "}
          Current service time:{" "}
          <b>
            {date(state.now)} {time(state.now)}
          </b>
          .
        </p>
      </div>
      <label className="field">
        Journey to test
        <select
          value={run?.id || ""}
          onChange={(e) => setSelected(e.target.value)}
        >
          {state.runs.map((r) => (
            <option key={r.id} value={r.id}>
              {date(r.starts)} · {time(r.starts)} · {r.direction} · {r.mode} ·{" "}
              {r.status}
            </option>
          ))}
        </select>
      </label>
      {run && (
        <>
          <div className="actions">
            {(["evening", "final", "arrival"] as const).map((kind) => (
              <button
                className="secondary"
                key={kind}
                disabled={
                  busy ||
                  Date.parse(checkpoint(run, kind)) < Date.parse(state.now)
                }
                onClick={() =>
                  act(
                    { type: "clock", now: checkpoint(run, kind) },
                    "Test clock advanced.",
                  )
                }
              >
                {kind === "evening"
                  ? "Night before · 18:00"
                  : kind === "final"
                    ? "15 minutes before pickup"
                    : "Destination time"}
              </button>
            ))}
            <button
              className="secondary"
              disabled={
                busy ||
                Date.parse(addMinutes(run.starts, -4)) < Date.parse(state.now)
              }
              onClick={() =>
                act(
                  { type: "clock", now: addMinutes(run.starts, -4) },
                  "Missed-confirmation expiry evaluated.",
                )
              }
            >
              Pass final response window
            </button>
          </div>
          <h3>Synthetic co-rider responses</h3>
          {liveSeats(run)
            .filter((s) => !s.mine)
            .map((s) => (
              <div className="response-row" key={s.id}>
                <span>
                  {state.students.find((p) => p.id === s.studentId)?.name}
                </span>
                {(["evening", "final"] as const).map((kind) => (
                  <button
                    className="quiet"
                    key={kind}
                    disabled={
                      busy ||
                      !!s[kind] ||
                      s.status !== "reserved" ||
                      !confirmationWindow(run, kind, state.now).available
                    }
                    onClick={() => act({ type: kind, seatId: s.id })}
                  >
                    {kind === "evening"
                      ? "Confirm night before"
                      : "Confirm ready"}
                    {s[kind] ? " ✓" : ""}
                  </button>
                ))}
              </div>
            ))}
          <h3>Pickup checkpoints</h3>
          <div className="actions">
            {liveSeats(run).map((s, i) => (
              <button
                key={s.id}
                className="quiet"
                disabled={busy || Date.parse(s.pickup) < Date.parse(state.now)}
                onClick={() => act({ type: "clock", now: s.pickup })}
              >
                Pickup {i + 1} · {time(s.pickup)}
              </button>
            ))}
          </div>
          <p className="fine">
            Use the Student and Driver workspaces for their own actions. A
            captain cannot submit a student’s attendance check.
          </p>
        </>
      )}
      <Feedback error={error || resetError} notice={notice} />
      <div className="test-reset">
        <Modal trigger="Reset sandbox…" title="Start a fresh sandbox">
          {(close) => (
            <>
              <p>
                This clears the shared test bookings, payments and balances for
                all sandbox roles. The older booking API’s data is separate.
              </p>
              <button
                className="primary"
                onClick={async () => {
                  try {
                    await adapter.reset();
                    close();
                  } catch (e) {
                    setResetError((e as Error).message);
                  }
                }}
              >
                Reset and use real time
              </button>
            </>
          )}
        </Modal>
      </div>
    </section>
  );
}
