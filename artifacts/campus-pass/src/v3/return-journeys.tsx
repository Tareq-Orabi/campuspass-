import { useState } from "react";
import { Home, Clock3, Users, CarFront } from "lucide-react";
import { adapter, useCampus } from "./adapter";
import { date, time, coinPrice, type BookingRequest } from "./domain";
import { Feedback } from "./components";

function ReturnJourney({ request }: { request: BookingRequest }) {
  const state = useCampus();
  const [editing, setEditing] = useState(false),
    [pickup, setPickup] = useState(time(request.pickup));
  const [mode, setMode] = useState(request.mode),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const run = state.runs.find((r) => r.id === request.runId);
  const seat = run?.seats.find((s) => s.mine);
  const closed =
    ["cancelled", "expired"].includes(request.status) ||
    (seat && ["completed", "dispatched", "cancelled"].includes(seat.status));
  const privateOption = request.options?.find((o) => o.mode === "PRIVATE");
  const nextShared =
    request.options?.filter((o) => o.mode === "SHARED").slice(0, 1) || [];
  async function send(path: string, data: object) {
    setBusy(true);
    setError("");
    try {
      await adapter.call(`/returns/${request.id}/${path}`, {
        ...data,
        revision: request.revision || 0,
        key: crypto.randomUUID(),
      });
      setEditing(false);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      await adapter.refresh();
    } finally {
      setBusy(false);
    }
  }
  return (
    <article className="return-journey">
      <div className="section-title">
        <div>
          <span className="eyebrow">
            <Home size={15} /> BACK HOME · {date(request.pickup)}
          </span>
          <h3>Finish campus at {time(request.pickup)}</h3>
        </div>
        <span className="status">
          {closed
            ? seat?.status || request.status
            : request.status === "scheduled"
              ? "Scheduled"
              : request.status === "offered"
                ? seat?.status === "reserved"
                  ? "Reserved"
                  : seat?.status === "unfulfilled"
                    ? "Ride unavailable"
                    : "Offer ready below"
                : "Choose your ride"}
        </span>
      </div>
      <p>
        {request.from.label} → {request.to.label}
      </p>
      {request.status === "scheduled" && (
        <p className="return-search-note">
          <Clock3 size={18} /> Search starts at {time(request.searchAt!)} — one
          hour before you finish.
        </p>
      )}
      {seat?.status === "unfulfilled" && (
        <p className="feedback warning">
          This offer is no longer available. Change your finish time to search
          again.
        </p>
      )}
      {request.status === "offered" &&
        seat?.status !== "unfulfilled" &&
        !closed && (
          <p className="return-search-note">
            Review your {run?.mode === "PRIVATE" ? "Private" : "Shared"} ride
            below.{" "}
            {seat?.status === "offered"
              ? "Accept the fare to reserve it."
              : "Your fare is reserved. Confirm readiness before pickup."}
          </p>
        )}
      {!closed && !editing && (
        <button
          className="secondary"
          disabled={busy}
          onClick={() => {
            setPickup(
              new Date(Date.parse(request.pickup) + 10800000)
                .toISOString()
                .slice(11, 16),
            );
            setMode(request.mode);
            setEditing(true);
          }}
        >
          Change finish time or ride
        </button>
      )}
      {editing && (
        <form
          className="return-edit"
          onSubmit={(e) => {
            e.preventDefault();
            void send("update", {
              pickup: request.pickup.slice(0, 10) + "T" + pickup + ":00+03:00",
              mode,
            });
          }}
        >
          <label className="field">
            My new finish time
            <input
              required
              type="time"
              value={pickup}
              onChange={(e) => setPickup(e.target.value)}
              onInput={(e) => setPickup(e.currentTarget.value)}
            />
          </label>
          <fieldset className="return-mode">
            <legend>How would you like to go home?</legend>
            {(["SHARED", "PRIVATE"] as const).map((value) => (
              <label key={value}>
                <input
                  type="radio"
                  name={`return-mode-${request.id}`}
                  value={value}
                  checked={mode === value}
                  onChange={() => setMode(value)}
                />
                {value === "SHARED"
                  ? "Shared · find an empty seat"
                  : "Private · pay with coins"}
              </label>
            ))}
          </fieldset>
          <p className="fine">
            This changes only this day’s return. Any previous seat is released
            and its reserved coins returned. If your new time is less than an
            hour away, we search immediately. A fare is charged only after the
            ride is completed.
          </p>
          <div className="actions">
            <button className="primary" disabled={busy}>
              {busy ? "Updating…" : "Update return"}
            </button>
            <button
              type="button"
              className="quiet"
              disabled={busy}
              onClick={() => setEditing(false)}
            >
              Keep current trip
            </button>
          </div>
        </form>
      )}
      {request.status === "choices" && !editing && (
        <div className="return-alternatives">
          <div>
            <h4>
              {request.mode === "SHARED"
                ? "No Shared seat at your finish time"
                : "No Private captain available yet"}
            </h4>
            <p>
              Choose an alternative, or keep this page open while availability
              updates. We never switch your ride or charge you automatically.
            </p>
          </div>
          <div className="return-options">
            <section>
              <CarFront />
              <h4>Book a Private ride</h4>
              {privateOption ? (
                <>
                  <b>
                    {time(privateOption.pickup)} ·{" "}
                    {coinPrice(privateOption.fare)}
                  </b>
                  <p>
                    {privateOption.driverName} · estimated arrival{" "}
                    {time(privateOption.arrival)}
                  </p>
                  <small>Prototype fare estimate · captain must accept</small>
                  <button
                    className="primary"
                    disabled={busy}
                    onClick={() =>
                      send("choose", {
                        optionId: privateOption.id,
                        fare: privateOption.fare,
                      })
                    }
                  >
                    Reserve Private · {coinPrice(privateOption.fare)}
                  </button>
                </>
              ) : (
                <p>
                  No available captain right now. You can change your time or
                  wait for availability.
                </p>
              )}
            </section>
            <section>
              <Users />
              <h4>Next available Shared ride</h4>
              {nextShared.length ? (
                nextShared.map((o) => (
                  <div key={o.id}>
                    <b>
                      {time(o.pickup)} · wait{" "}
                      {o.waitMinutes >= 60
                        ? `${Math.floor(o.waitMinutes / 60)} hour${o.waitMinutes >= 120 ? "s" : ""}${o.waitMinutes % 60 ? ` ${o.waitMinutes % 60} min` : ""}`
                        : `${o.waitMinutes} min`}
                    </b>
                    <p>
                      {o.driverName} · {o.seatsAvailable} empty{" "}
                      {o.seatsAvailable === 1 ? "seat" : "seats"}
                      <br />
                      Estimated arrival {time(o.arrival)} · {coinPrice(o.fare)}
                    </p>
                    <button
                      className="secondary"
                      disabled={busy}
                      onClick={() =>
                        send("choose", { optionId: o.id, fare: o.fare })
                      }
                    >
                      Wait & reserve Shared
                    </button>
                  </div>
                ))
              ) : (
                <p>
                  No compatible upcoming Shared ride today. We keep checking; a
                  later ride is never booked without your choice.
                </p>
              )}
            </section>
          </div>
          <p className="fine">
            Seats and captains are checked again when you reserve. Coins are
            held once; cancelling before boarding releases the hold.
          </p>
        </div>
      )}
      <Feedback error={error} notice="" />
    </article>
  );
}
export function ReturnJourneys() {
  const state = useCampus();
  const requests = (state.bookingRequests || [])
    .filter(
      (r) =>
        r.direction === "Return" &&
        !["cancelled", "expired"].includes(r.status),
    )
    .sort((a, b) => a.pickup.localeCompare(b.pickup));
  const [limit, setLimit] = useState(5);
  if (!requests.length) return null;
  return (
    <section className="return-journeys">
      <div className="section-title">
        <div>
          <span className="eyebrow">YOUR DAY CAN CHANGE</span>
          <h2>Your way home</h2>
        </div>
      </div>
      <p>
        Return selected with your plan. We search one hour before your finish
        time. Private returns use Campus coins; Shared returns look for
        compatible empty seats.
      </p>
      {requests.slice(0, limit).map((r) => (
        <ReturnJourney key={r.id} request={r} />
      ))}
      {limit < requests.length && (
        <button className="quiet" onClick={() => setLimit(limit + 5)}>
          Show more return days
        </button>
      )}
    </section>
  );
}
