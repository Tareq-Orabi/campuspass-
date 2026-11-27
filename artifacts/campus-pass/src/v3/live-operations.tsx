import { useEffect, useState } from "react";
import {
  CalendarDays,
  Clock3,
  MapPin,
  Users,
  ShieldCheck,
  Mail,
  CircleCheck,
} from "lucide-react";
import { adapter, useCampus } from "./adapter";
import { api, type Account } from "./account";
import { date, time, type BookingRequest, type VehicleRun } from "./domain";

export function PendingRequests({ compact = false }: { compact?: boolean }) {
  const state = useCampus();
  const [error, setError] = useState(""),
    [busy, setBusy] = useState("");
  const waiting = (state.bookingRequests || []).filter(
    (r) => !r.autoReturn && r.status === "waiting",
  );
  const [page, setPage] = useState(0);
  const current = Math.min(
    page,
    Math.max(0, Math.ceil(waiting.length / 6) - 1),
  );
  if (!waiting.length) return null;
  return (
    <section className="pending-requests">
      <div className="section-title">
        <div>
          <span className="eyebrow">WE’RE WORKING ON YOUR RIDE</span>
          <h2>
            {waiting.length} {waiting.length === 1 ? "journey" : "journeys"}{" "}
            awaiting a quote
          </h2>
        </div>
        <span className="status amber">Awaiting assignment</span>
      </div>
      <p>
        Operations will review your pickup and match an approved captain. Your
        seat is reserved only after you accept a quoted offer.
      </p>
      {error && (
        <p role="alert" className="feedback error">
          {error}
        </p>
      )}
      {!compact && (
        <>
          <div className="request-list">
            {waiting.slice(current * 6, current * 6 + 6).map((r) => (
              <article className="request-row" key={r.id}>
                <span
                  className={`request-icon ${r.direction === "Return" ? "return" : ""}`}
                >
                  <MapPin size={20} />
                </span>
                <div>
                  <b>
                    {r.direction === "Outbound" ? "To campus" : "From campus"} ·{" "}
                    {r.mode === "PRIVATE" ? "Private" : "Shared"}
                  </b>
                  <p>
                    {r.from.label} → {r.to.label}
                  </p>
                  <small>
                    {date(r.pickup)} · {time(r.pickup)} · Amman
                  </small>
                </div>
                <button
                  className="quiet"
                  disabled={!!busy}
                  onClick={async () => {
                    setBusy(r.id);
                    try {
                      await adapter.call("/requests/" + r.id + "/cancel", {});
                    } catch (e) {
                      setError(String(e instanceof Error ? e.message : e));
                    } finally {
                      setBusy("");
                    }
                  }}
                >
                  {busy === r.id ? "Cancelling…" : "Cancel request"}
                </button>
              </article>
            ))}
          </div>
          {waiting.length > 6 && (
            <div className="table-pagination">
              <span>
                Page {current + 1} of {Math.ceil(waiting.length / 6)}
              </span>
              <div>
                <button
                  className="secondary"
                  disabled={current === 0}
                  onClick={() => setPage(current - 1)}
                >
                  Previous
                </button>
                <button
                  className="secondary"
                  disabled={(current + 1) * 6 >= waiting.length}
                  onClick={() => setPage(current + 1)}
                >
                  Next
                </button>
              </div>
            </div>
          )}
        </>
      )}
    </section>
  );
}

export function LiveOperations() {
  const state = useCampus();
  const [section, setSection] = useState("requests"),
    [accounts, setAccounts] = useState<Account[]>([]),
    [deliveries, setDeliveries] = useState<any>(null),
    [error, setError] = useState(""),
    [notice, setNotice] = useState(""),
    [busy, setBusy] = useState(false);
  const [selected, setSelected] = useState<string[]>([]),
    [query, setQuery] = useState(""),
    [page, setPage] = useState(0);
  const waiting = (state.bookingRequests || []).filter((r) =>
    ["waiting", "choices"].includes(r.status),
  );
  const rows = waiting.filter((r) =>
    `${state.students.find((s) => s.id === r.studentId)?.name} ${r.from.label} ${r.to.label} ${date(r.pickup)} ${r.mode}`
      .toLowerCase()
      .includes(query.toLowerCase()),
  );
  const current = Math.min(page, Math.max(0, Math.ceil(rows.length / 8) - 1));
  const selectedRequests = waiting.filter((r) => selected.includes(r.id));
  async function load() {
    try {
      const [a, d] = await Promise.all([
        api("/api/v3/accounts"),
        api("/api/notifications/operations/status"),
      ]);
      setAccounts(a);
      setDeliveries(d);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }
  useEffect(() => {
    void load();
  }, [section]);
  async function action(fn: () => Promise<unknown>, message: string) {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await fn();
      setNotice(message);
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="live-ops">
      <div className="section-title">
        <div>
          <span className="eyebrow">DAILY OPERATIONS</span>
          <h2>Keep the campus moving.</h2>
        </div>
        <button className="quiet" onClick={load}>
          Refresh
        </button>
      </div>
      <div className="ops-work-tabs">
        {[
          ["requests", "Ride requests", waiting.length, CalendarDays],
          [
            "accounts",
            "Accounts",
            accounts.filter((a) => a.role === "driver" && !a.approved).length,
            Users,
          ],
          ["delivery", "Reminders", "", Mail],
          ["funding", "Received payments", "", CircleCheck],
        ].map(([key, label, count, Icon]) => {
          const Glyph = Icon as typeof Users;
          return (
            <button
              key={String(key)}
              aria-pressed={section === key}
              onClick={() => {
                setSection(String(key));
                setError("");
                setNotice("");
              }}
            >
              <Glyph size={18} />
              {String(label)}
              {count !== "" && <span>{String(count)}</span>}
            </button>
          );
        })}
      </div>
      {error && (
        <p className="feedback error" role="alert">
          {error}
        </p>
      )}
      {notice && (
        <p className="feedback success" role="status">
          {notice}
        </p>
      )}
      {section === "requests" && (
        <>
          <p className="muted">
            Select one Private request or 2–4 Shared requests using the same
            time and meeting points. Check the complete route before sending a
            quote.
          </p>
          <label className="field">
            Find a request
            <input
              type="search"
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                setPage(0);
              }}
              placeholder="Student, location, date or ride type"
            />
          </label>
          <div className="request-list">
            {rows.slice(current * 8, current * 8 + 8).map((r) => (
              <label
                className={`request-row ${selected.includes(r.id) ? "selected" : ""}`}
                key={r.id}
              >
                <input
                  type="checkbox"
                  checked={selected.includes(r.id)}
                  disabled={!selected.includes(r.id) && selected.length >= 4}
                  onChange={(e) =>
                    setSelected(
                      e.target.checked
                        ? [...selected, r.id]
                        : selected.filter((id) => id !== r.id),
                    )
                  }
                />
                <div>
                  <b>
                    {state.students.find((s) => s.id === r.studentId)?.name} ·{" "}
                    {r.mode === "PRIVATE" ? "Private" : "Shared"}
                  </b>
                  <p>
                    {r.direction === "Outbound" ? "To campus" : "From campus"} ·{" "}
                    {r.from.label}
                  </p>
                  <small>
                    {date(r.pickup)} · {time(r.pickup)}
                    {r.deadline ? ` · Arrive by ${time(r.deadline)}` : ""}
                  </small>
                </div>
                <span className="status amber">Awaiting quote</span>
              </label>
            ))}
          </div>
          {!rows.length && (
            <div className="notification-empty">
              <CalendarDays />
              <h3>No waiting requests.</h3>
              <p>New student plans will appear here.</p>
            </div>
          )}
          {rows.length > 8 && (
            <div className="table-pagination">
              <span>
                Page {current + 1} of {Math.ceil(rows.length / 8)}
              </span>
              <div>
                <button
                  className="secondary"
                  disabled={!current}
                  onClick={() => setPage(current - 1)}
                >
                  Previous
                </button>
                <button
                  className="secondary"
                  disabled={(current + 1) * 8 >= rows.length}
                  onClick={() => setPage(current + 1)}
                >
                  Next
                </button>
              </div>
            </div>
          )}
          {selectedRequests.length > 0 && (
            <form
              className="quote-form"
              onSubmit={(e) => {
                e.preventDefault();
                const f = Object.fromEntries(new FormData(e.currentTarget));
                void action(async () => {
                  await adapter.call("/quotes", {
                    requestIds: selectedRequests.map((r) => r.id),
                    driverId: f.driverId,
                    fare: Math.round(Number(f.fare) * 1000),
                    payout: Math.round(Number(f.payout) * 1000),
                    durationMinutes: Number(f.duration),
                    distanceKm: Number(f.distance),
                    key: crypto.randomUUID(),
                  });
                  setSelected([]);
                }, "Quote sent. Students and the captain must accept.");
              }}
            >
              <h3>
                Quote for {selectedRequests.length}{" "}
                {selectedRequests.length === 1 ? "student" : "students"}
              </h3>
              <div className="quote-fields">
                <label className="field">
                  Approved captain
                  <select name="driverId" required defaultValue="">
                    <option value="" disabled>
                      Choose an available captain
                    </option>
                    {state.drivers
                      .filter((d) => d.eligible && d.available)
                      .map((d) => (
                        <option key={d.id} value={d.id}>
                          {d.name} · {d.capacity} seats
                        </option>
                      ))}
                  </select>
                </label>
                <label className="field">
                  Fare per student · JOD
                  <input
                    name="fare"
                    type="number"
                    required
                    min="0.001"
                    max="100"
                    step="0.001"
                  />
                </label>
                <label className="field">
                  Captain payout · JOD
                  <input
                    name="payout"
                    type="number"
                    required
                    min="0.001"
                    max="400"
                    step="0.001"
                  />
                </label>
                <label className="field">
                  Route duration · minutes
                  <input
                    name="duration"
                    type="number"
                    required
                    min="5"
                    max="180"
                  />
                </label>
                <label className="field">
                  Route distance · km
                  <input
                    name="distance"
                    type="number"
                    required
                    min="0.1"
                    max="150"
                    step="0.1"
                  />
                </label>
              </div>
              <label className="check-field">
                <input type="checkbox" required />I checked the route, meeting
                points, travel time and quoted amounts.
              </label>
              <button className="primary" disabled={busy}>
                {busy ? "Saving…" : "Send fare and route offer"}
              </button>
            </form>
          )}
        </>
      )}
      {section === "accounts" && (
        <>
          <p className="muted">
            Approve captains after reviewing their identity and vehicle outside
            the app. Email verification is required first.
          </p>
          <div className="account-review-list">
            {accounts.map((a) => (
              <article className="request-row" key={a.id}>
                <span className="demo-avatar">{a.name[0]}</span>
                <div>
                  <b>
                    {a.name} · {a.role}
                  </b>
                  <p>{a.email}</p>
                  {a.role === "driver" && (
                    <small>
                      {a.profile.plate} · {a.profile.capacity} seats
                    </small>
                  )}
                </div>
                <span className={`status ${a.verified ? "green" : "amber"}`}>
                  {a.verified ? "Email verified" : "Email pending"}
                </span>
                {a.role === "driver" &&
                  (a.approved ? (
                    <span className="status green">Approved</span>
                  ) : (
                    <button
                      className="secondary"
                      disabled={busy || !a.verified}
                      onClick={() =>
                        action(async () => {
                          await api(
                            "/api/v3/accounts/" + a.id + "/approve",
                            {},
                          );
                          await adapter.refresh();
                        }, "Captain approved.")
                      }
                    >
                      Approve captain
                    </button>
                  ))}
              </article>
            ))}
          </div>
        </>
      )}
      {section === "delivery" && deliveries && (
        <>
          <div className="delivery-health">
            {[
              ["email", "Email provider"],
              ["push", "Browser push"],
              ["worker", "Reminder worker"],
              ["https", "Secure public URL"],
            ].map(([key, label]) => (
              <div key={key}>
                <span
                  className={`status ${deliveries.configuration[key] ? "green" : "amber"}`}
                >
                  {deliveries.configuration[key] ? "Ready" : "Needs setup"}
                </span>
                <b>{label}</b>
              </div>
            ))}
          </div>
          <p className="muted">
            Reminders are queued for 18:00 the previous evening and 15 minutes
            before departure. Failed delivery is retried while the confirmation
            window is open.
          </p>
          <div className="table-scroll">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Channel</th>
                  <th>Status</th>
                  <th>Attempts</th>
                  <th>Scheduled / retry</th>
                  <th>Delivery detail</th>
                </tr>
              </thead>
              <tbody>
                {deliveries.deliveries.map((d: any) => (
                  <tr key={d.id}>
                    <td>{d.channel}</td>
                    <td>
                      <span className="status">{d.status}</span>
                    </td>
                    <td>{d.attempts}</td>
                    <td>
                      {new Date(d.due * 1000).toLocaleString("en-GB", {
                        timeZone: "Asia/Amman",
                      })}
                    </td>
                    <td>{d.error || "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {!deliveries.deliveries.length && (
            <p className="notification-empty">No messages queued yet.</p>
          )}
        </>
      )}
      {section === "funding" && (
        <form
          className="quote-form"
          onSubmit={(e) => {
            e.preventDefault();
            const form = e.currentTarget;
            const f = Object.fromEntries(new FormData(form));
            void action(async () => {
              await adapter.call("/credits", {
                studentId: f.studentId,
                amount: Math.round(Number(f.amount) * 1000),
                reference: f.reference,
              });
              form.reset();
            }, "Received payment recorded in the student’s Shared balance.");
          }}
        >
          <h3>Record a received payment</h3>
          <p>
            Use the receipt reference from an actual cash or bank payment. This
            form does not charge a card or transfer money.
          </p>
          <div className="quote-fields">
            <label className="field">
              Student
              <select name="studentId" required defaultValue="">
                <option value="" disabled>
                  Choose a student
                </option>
                {accounts
                  .filter((a) => a.role === "student")
                  .map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.name} · {a.email}
                    </option>
                  ))}
              </select>
            </label>
            <label className="field">
              Amount received · JOD
              <input
                name="amount"
                required
                type="number"
                min="0.001"
                max="1000"
                step="0.001"
              />
            </label>
            <label className="field">
              Unique payment receipt reference
              <input name="reference" required minLength={8} maxLength={120} />
            </label>
          </div>
          <label className="check-field">
            <input type="checkbox" required />I verified this payment was
            received.
          </label>
          <button className="primary" disabled={busy}>
            Record received payment
          </button>
        </form>
      )}
    </section>
  );
}

export function AssignCaptain({ run }: { run: VehicleRun }) {
  const state = useCampus();
  const [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  return (
    <form
      className="assign-captain"
      onSubmit={async (e) => {
        e.preventDefault();
        setBusy(true);
        setError("");
        try {
          await adapter.call("/runs/" + run.id + "/assign", {
            driverId: new FormData(e.currentTarget).get("driverId"),
          });
        } catch (e) {
          setError(e instanceof Error ? e.message : String(e));
        } finally {
          setBusy(false);
        }
      }}
    >
      <label className="field">
        Reassign captain
        <select required name="driverId" defaultValue="">
          <option disabled value="">
            Choose a captain
          </option>
          {state.drivers
            .filter((d) => d.available && d.eligible && d.id !== run.driverId)
            .map((d) => (
              <option key={d.id} value={d.id}>
                {d.name}
              </option>
            ))}
        </select>
      </label>
      <button className="secondary" disabled={busy}>
        Request captain acceptance
      </button>
      {error && <p role="alert">{error}</p>}
    </form>
  );
}
