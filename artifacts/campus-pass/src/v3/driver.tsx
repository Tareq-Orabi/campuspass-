import { useEffect, useState } from "react";
import { CarFront, Route, Wallet, Check, MapPin } from "lucide-react";
import { useAction, useCampus } from "./adapter";
import { Feedback, Heading } from "./components";
import {
  addMinutes,
  date,
  liveSeats,
  money,
  time,
  type VehicleRun,
} from "./domain";
import { LIVE } from "./account";
import { JourneyOverview, TripEndpoints } from "./ride-experience";
export default function DriverPage() {
  const state = useCampus();
  const [sandboxDriverId, setDriver] = useState(
    () => sessionStorage.getItem("campus-captain") || "b",
  );
  const driverId = LIVE ? state.currentUser?.id || "" : sandboxDriverId;
  const [filter, setFilter] = useState("active"),
    [query, setQuery] = useState(""),
    [day, setDay] = useState("");
  const { act, busy, error, notice } = useAction({
    role: "driver",
    id: driverId,
  });
  const [page, setPage] = useState(0);
  useEffect(() => setPage(0), [filter, query, day, driverId]);
  const driver = state.drivers.find((d) => d.id === driverId)!;
  const assigned = state.runs.filter((r) => r.driverId === driverId);
  const runs = assigned
    .filter(
      (r) =>
        (filter === "all" ||
          (filter === "active"
            ? !["completed", "unfulfilled"].includes(r.status) ||
              state.payments.some((p) => p.runId === r.id && p.status === "due")
            : r.status === filter)) &&
        (!day || date(r.starts) === day) &&
        (!query ||
          `${r.id} ${r.direction} ${r.stops.map((s) => s.label).join(" ")}`
            .toLowerCase()
            .includes(query.toLowerCase())),
    )
    .sort((a, b) => Date.parse(a.starts) - Date.parse(b.starts));
  const pageCount = Math.max(1, Math.ceil(runs.length / 10));
  const currentPage = Math.min(page, pageCount - 1);
  const nextRun = [...assigned]
    .filter((run) => !["completed", "unfulfilled"].includes(run.status))
    .sort(
      (a, b) =>
        Number(b.status === "dispatched") - Number(a.status === "dispatched") ||
        Date.parse(a.starts) - Date.parse(b.starts),
    )[0];
  const paid = state.payouts
    .filter((p) => p.driverId === driverId)
    .reduce((n, p) => n + p.amount, 0);
  if (!driver)
    return (
      <div className="empty-state">
        <h2>Your captain workspace is getting ready.</h2>
        <p>
          Verify your email and complete operations review to receive
          assignments.
        </p>
      </div>
    );
  return (
    <>
      <Heading
        eyebrow="CAPTAIN WORKSPACE"
        title={`A clear road ahead, ${driver.name}.`}
      >
        Your route, your passengers, and one clear next step.
      </Heading>
      <div className="workspace-stats">
        <div>
          <span className="stat-icon">
            <Route />
          </span>
          <div>
            <small>Assigned routes</small>
            <b>{assigned.length}</b>
          </div>
        </div>
        <div>
          <span className="stat-icon">
            <CarFront />
          </span>
          <div>
            <small>New offers</small>
            <b>{assigned.filter((r) => r.status === "offered").length}</b>
          </div>
        </div>
        <div>
          <span className="stat-icon">
            <Wallet />
          </span>
          <div>
            <small>Recorded earnings</small>
            <b>{money(paid)}</b>
          </div>
        </div>
      </div>
      <div className="driver-toolbar">
        {!LIVE && (
          <label className="field">
            Sandbox captain
            <select
              value={driverId}
              onChange={(e) => {
                setDriver(e.target.value);
                sessionStorage.setItem("campus-captain", e.target.value);
              }}
            >
              {state.drivers.map((d) => (
                <option value={d.id} key={d.id}>
                  {d.name} ·{" "}
                  {assigned.length && driverId === d.id
                    ? assigned.length
                    : state.runs.filter((r) => r.driverId === d.id).length}{" "}
                  routes
                </option>
              ))}
            </select>
          </label>
        )}
        <label className="check-field">
          <input
            type="checkbox"
            checked={driver.available}
            disabled={
              busy ||
              !driver.eligible ||
              assigned.some((r) => r.status === "dispatched")
            }
            onChange={(e) =>
              act({
                type: "availability",
                driverId,
                available: e.target.checked,
              })
            }
          />
          {driver.available
            ? "Online · available for assignments"
            : "Offline · not receiving assignments"}
        </label>
        <span>
          {driver.plate} · {driver.capacity} passenger seats
        </span>
      </div>
      {nextRun && <JourneyOverview run={nextRun} captain />}
      <div className="table-toolbar">
        <label className="field">
          Find a route
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Meeting point or route"
          />
        </label>
        <label className="field">
          Service date
          <select value={day} onChange={(e) => setDay(e.target.value)}>
            <option value="">All dates</option>
            {[...new Set(assigned.map((r) => date(r.starts)))].map((d) => (
              <option key={d}>{d}</option>
            ))}
          </select>
        </label>
        <label className="field">
          Status
          <select value={filter} onChange={(e) => setFilter(e.target.value)}>
            {[
              "active",
              "all",
              "offered",
              "accepted",
              "dispatched",
              "completed",
              "unfulfilled",
              "replacement",
            ].map((s) => (
              <option key={s} value={s}>
                {s === "active" ? "Upcoming & in progress" : s}
              </option>
            ))}
          </select>
        </label>
      </div>
      <Feedback error={error} notice={notice} />
      {!runs.length && (
        <div className="empty-state">
          <CarFront size={34} />
          <h2>No routes in this view.</h2>
          <p>New assignments will appear here automatically.</p>
        </div>
      )}
      <div className="driver-runs">
        {runs.slice(currentPage * 10, currentPage * 10 + 10).map((run) => {
          const seats = liveSeats(run),
            ready = seats.every(
              (s) =>
                s.status === "reserved" &&
                (run.confirmationPolicy === "departure" || s.evening) &&
                s.final,
            ),
            now = Date.parse(state.now);
          const nextStop = run.stops.find(
            (s) => s.seatId && !run.pickedUp.includes(s.seatId),
          );
          const complete =
            seats.every((s) => run.pickedUp.includes(s.id)) &&
            now >= Date.parse(run.ends);
          const payment = state.payments.find((p) => p.runId === run.id);
          return (
            <article className="run-card" key={run.id}>
              <div className="driver-run-layout">
                <div className="driver-run-overview">
                  <div className="run-top">
                    <span className="eyebrow">
                      {date(run.starts)} ·{" "}
                      {run.direction === "Outbound"
                        ? "TO CAMPUS"
                        : "FROM CAMPUS"}
                    </span>
                    <span className="status">{run.status}</span>
                  </div>
                  <h2>
                    {time(run.starts)} · Campus{" "}
                    {run.mode === "SHARED" ? "Shared" : "Private"}
                  </h2>
                  <p>
                    {seats.length} passenger{seats.length === 1 ? "" : "s"} ·
                    Estimated arrival {time(run.ends)}
                  </p>
                  <div className="driver-pay">
                    <span>Your agreed earnings</span>
                    <b>{money(run.payout)}</b>
                  </div>
                  <TripEndpoints run={run} />
                  <div className="actions">
                    {run.status === "offered" && (
                      <>
                        <button
                          className="primary"
                          disabled={busy || !driver.available}
                          onClick={() =>
                            act(
                              { type: "driverAccept", runId: run.id },
                              "Route accepted.",
                            )
                          }
                        >
                          Accept route
                        </button>
                        <button
                          className="quiet"
                          disabled={busy}
                          onClick={() =>
                            act(
                              { type: "decline", runId: run.id },
                              "Operations will find another captain.",
                            )
                          }
                        >
                          Decline
                        </button>
                      </>
                    )}
                    {run.status === "accepted" && !run.arrivedAt && (
                      <button
                        className="primary"
                        disabled={
                          busy ||
                          now < Date.parse(addMinutes(run.starts, -30)) ||
                          now > Date.parse(run.starts)
                        }
                        onClick={() =>
                          act(
                            { type: "arrive", runId: run.id },
                            "Your arrival is recorded.",
                          )
                        }
                      >
                        <MapPin size={16} />
                        I’m at the pickup point
                      </button>
                    )}
                    {run.status === "accepted" && run.arrivedAt && (
                      <button
                        className="primary"
                        disabled={
                          busy ||
                          !ready ||
                          now < Date.parse(addMinutes(run.starts, -15)) ||
                          now > Date.parse(run.starts)
                        }
                        onClick={() =>
                          act(
                            { type: "dispatch", runId: run.id },
                            "Ready to board. Record each passenger when picked up.",
                          )
                        }
                      >
                        Start boarding
                      </button>
                    )}
                    {run.status === "dispatched" && nextStop?.seatId && (
                      <button
                        className="primary"
                        disabled={busy || now < Date.parse(nextStop.at)}
                        onClick={() =>
                          act(
                            {
                              type: "pickup",
                              runId: run.id,
                              seatId: nextStop.seatId!,
                            },
                            "Passenger pickup recorded.",
                          )
                        }
                      >
                        Picked up{" "}
                        {
                          state.students.find(
                            (s) =>
                              s.id ===
                              seats.find((p) => p.id === nextStop.seatId)
                                ?.studentId,
                          )?.name
                        }
                      </button>
                    )}
                    {run.status === "dispatched" && !nextStop && (
                      <button
                        className="primary"
                        disabled={busy || !complete}
                        onClick={() =>
                          act(
                            { type: "complete", runId: run.id },
                            run.mode === "PRIVATE" &&
                              run.paymentMethod !== "COINS"
                              ? "Ride completed. Collect the agreed JOD fare."
                              : "Ride completed. Earnings recorded.",
                          )
                        }
                      >
                        Complete at destination
                      </button>
                    )}
                    {run.status === "completed" &&
                      payment?.status === "due" && (
                        <button
                          className="primary"
                          disabled={busy}
                          onClick={() =>
                            act(
                              { type: "payPrivate", runId: run.id },
                              "Cash collection recorded once.",
                            )
                          }
                        >
                          Record {money(payment.amount)} cash received
                        </button>
                      )}
                  </div>
                  {run.status === "accepted" && (
                    <p className="fine">
                      {!run.arrivedAt
                        ? "Report arrival from 30 minutes before pickup."
                        : !ready
                          ? "Wait for passengers to complete their required checks. Their readiness updates automatically."
                          : "Everyone is ready. Boarding opens 15 minutes before pickup."}
                    </p>
                  )}
                  {run.status === "dispatched" && nextStop && (
                    <p className="fine">
                      Next pickup at {time(nextStop.at)}. The button becomes
                      available at that time.
                    </p>
                  )}
                  {run.status === "completed" && payment?.status === "paid" && (
                    <p className="locked">
                      <Check size={16} />
                      Cash received · {money(payment.amount)}
                    </p>
                  )}
                </div>
                <div className="driver-itinerary">
                  <h3>Passenger readiness</h3>
                  <div className="table-scroll">
                    <table className="data-table">
                      <thead>
                        <tr>
                          <th>Passenger</th>
                          <th>Night before</th>
                          <th>Ready</th>
                          <th>Pickup</th>
                        </tr>
                      </thead>
                      <tbody>
                        {seats.map((s) => (
                          <tr key={s.id}>
                            <th>
                              {
                                state.students.find((p) => p.id === s.studentId)
                                  ?.name
                              }
                            </th>
                            <td>
                              {run.confirmationPolicy === "departure"
                                ? "Same-day return"
                                : s.evening
                                  ? "Confirmed"
                                  : "Waiting"}
                            </td>
                            <td>{s.final ? "Confirmed" : "Waiting"}</td>
                            <td>
                              {run.pickedUp.includes(s.id)
                                ? "On board"
                                : time(s.pickup)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  <h3>Route stops</h3>
                  <ol className="stop-list">
                    {run.stops
                      .filter(
                        (s) =>
                          !s.seatId || seats.some((p) => p.id === s.seatId),
                      )
                      .map((s) => (
                        <li
                          key={s.id}
                          data-done={
                            !!s.seatId && run.pickedUp.includes(s.seatId)
                          }
                        >
                          <b>{time(s.at)}</b>
                          <span>
                            {s.label}
                            <small>
                              {s.kind === "pickup" ? "Pickup" : "Destination"}
                            </small>
                            {s.location && (
                              <a
                                className="text-link"
                                href={`https://www.openstreetmap.org/?mlat=${s.location.lat}&mlon=${s.location.lng}#map=17/${s.location.lat}/${s.location.lng}`}
                                target="_blank"
                                rel="noreferrer"
                              >
                                View location pin
                              </a>
                            )}
                          </span>
                        </li>
                      ))}
                  </ol>
                </div>
              </div>
            </article>
          );
        })}
      </div>
      {runs.length > 30 && (
        <p className="fine">
          Showing 30 routes. Select a service date to narrow this view.
        </p>
      )}
      {pageCount > 1 && (
        <div className="table-pagination">
          <span>
            {runs.length} routes · Page {currentPage + 1} of {pageCount}
          </span>
          <div>
            <button
              className="quiet"
              disabled={currentPage === 0}
              onClick={() => setPage(currentPage - 1)}
            >
              Previous
            </button>
            <button
              className="quiet"
              disabled={currentPage + 1 === pageCount}
              onClick={() => setPage(currentPage + 1)}
            >
              Next
            </button>
          </div>
        </div>
      )}
    </>
  );
}
