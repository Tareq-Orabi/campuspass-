import { useEffect, useState } from "react";
import { Link } from "wouter";
import {
  Wallet,
  CalendarDays,
  Clock3,
  ArrowUpRight,
  ArrowDownLeft,
  ShieldCheck,
  Route,
  Plus,
  ReceiptText,
  MapPin,
} from "lucide-react";
import { useAction, useCampus } from "./adapter";
import { LIVE, useCampusLocation } from "./account";
import { AIAdvisor } from "./ai-advisor";
import { ReturnJourneys } from "./return-journeys";
import { PendingRequests } from "./live-operations";
import {
  BalanceSummary,
  Feedback,
  Heading,
  Modal,
  RunCard,
} from "./components";
import {
  DAYS,
  usesBalance,
  money,
  coinPrice,
  parseMoney,
  date,
  time,
  wallet,
  localDay,
} from "./domain";
import { CampusServices, JourneyOverview, RideStart } from "./ride-experience";
import { actionNeeded, studentJourneys, upcomingJourneys } from "./journey-ui";

export function StudentHome() {
  const state = useCampus();
  const campus = useCampusLocation();
  const runs = upcomingJourneys(state);
  const attention = runs.filter((run) => actionNeeded(run, state.now));
  const totalJod = runs
    .filter((run) => !usesBalance(run))
    .reduce(
      (sum, run) =>
        sum + (run.seats.find((seat) => seat.mine)?.offer.fare || 0),
      0,
    );
  const totalCoins = runs
    .filter(usesBalance)
    .reduce(
      (sum, run) =>
        sum + (run.seats.find((seat) => seat.mine)?.offer.fare || 0),
      0,
    );
  const estimate =
    [totalJod ? money(totalJod) : "", totalCoins ? coinPrice(totalCoins) : ""]
      .filter(Boolean)
      .join(" + ") || coinPrice(0);
  return (
    <>
      <div className="commute-heading">
        <div>
          <span className="eyebrow">
            <MapPin size={14} /> {campus.label}
          </span>
          <h1>
            Your campus rides<span>.</span>
          </h1>
          <p>
            {state.currentUser
              ? `Hi, ${state.currentUser.name.split(" ")[0]}. `
              : ""}
            Choose a ride or check your next pickup.
          </p>
        </div>
        <Link className="primary" href="/student/plan">
          <Plus size={18} /> Plan a ride
        </Link>
      </div>
      {runs[0] && (
        <JourneyOverview run={runs[0]} action={`#ride-${runs[0].id}`} />
      )}
      <RideStart />
      <h2 className="campus-section-title">Campus services</h2>
      <CampusServices />
      {attention.length > 0 && (
        <div className="ride-attention">
          <Clock3 size={21} />
          <div>
            <b>
              {attention.length}{" "}
              {attention.length === 1 ? "journey needs" : "journeys need"} your
              response
            </b>
            <p>Review an offer or complete an open attendance check.</p>
          </div>
          <Link
            className="secondary"
            href={`/student/trips?run=${attention[0].id}`}
          >
            Review now
          </Link>
        </div>
      )}
      {LIVE && <PendingRequests compact />}
      <div className="dashboard-layout">
        <div>
          {runs[0] ? (
            <>
              <span className="eyebrow">Your next ride</span>
              <RunCard run={runs[0]} />
            </>
          ) : (
            <div className="empty-state">
              <Route size={30} />
              <h2>Your next ride starts here.</h2>
              <p>
                Pick your campus days and review each offer before you reserve.
              </p>
              <Link className="primary" href="/student/plan">
                Plan my commute
              </Link>
            </div>
          )}
          <div className="week-overview">
            <div className="section-title">
              <h2>Upcoming dates</h2>
              <Link className="text-link" href="/student/plan">
                Plan rides
              </Link>
            </div>
            {[...new Set(runs.map((r) => localDay(r.starts)))]
              .slice(0, 7)
              .map((day) => (
                <div className="week-row" key={day}>
                  <b>
                    <span>{date(`${day}T12:00:00+03:00`)}</span>
                  </b>
                  <div>
                    {runs
                      .filter((r) => localDay(r.starts) === day)
                      .map((r) => (
                        <Link href={`/student/trips?run=${r.id}`} key={r.id}>
                          {time(r.starts)} ·{" "}
                          {r.direction === "Outbound"
                            ? "To campus"
                            : "From campus"}{" "}
                          ·{" "}
                          {r.paymentMethod === "COINS" || r.mode === "SHARED"
                            ? coinPrice(r.seats.find((s) => s.mine)!.offer.fare)
                            : money(r.seats.find((s) => s.mine)!.offer.fare)}
                        </Link>
                      ))}
                  </div>
                </div>
              ))}
            {!runs.length && (
              <p className="muted">Your planned dates will appear here.</p>
            )}
          </div>
        </div>
        <aside>
          {(!state.plans.length ||
            state.plans.some(
              (p) => p.mode === "SHARED" || p.days.some((d) => d.back),
            )) && <BalanceSummary />}
          <div className="side-note">
            <CalendarDays />
            <h3>Schedule at a glance</h3>
            <b className="large-number">{runs.length}</b>
            <p>upcoming individual bookings</p>
            <div className="summary-line">
              <span>Quoted estimate</span>
              <b>{estimate}</b>
            </div>
            <p className="fine">
              Each fare is accepted and reserved individually. Unaccepted offers
              may expire.
            </p>
          </div>
          <div className="side-note">
            <Clock3 />
            <p className="eyebrow">Amman time</p>
            <b>
              {date(state.now)} · {time(state.now)}
            </b>
            <p className="fine">
              Your ride page shows both confirmation windows and updates
              automatically. All times are in Amman.
            </p>
          </div>
        </aside>
      </div>
      {state.unserved.length > 0 && (
        <div className="feedback warning">
          <b>{state.unserved.length} journeys need another match</b>
          <Link href="/student/trips">Review unserved journeys</Link>
        </div>
      )}
    </>
  );
}
export function TripsPage() {
  const state = useCampus();
  const getView = () =>
    window.location.hash === "#returns"
      ? "returns"
      : window.location.hash === "#campus-ai"
        ? "advisor"
        : "bookings";
  const [view, setView] = useState(getView);
  const [search, setSearch] = useState("");
  useEffect(() => {
    const update = () => setView(getView());
    window.addEventListener("hashchange", update);
    return () => window.removeEventListener("hashchange", update);
  }, []);
  const mine = studentJourneys(state);
  const [filter, setFilter] = useState("all");
  const [serviceDate, setServiceDate] = useState("");
  const [page, setPage] = useState(0);
  useEffect(() => setPage(0), [filter, serviceDate, search]);
  const requested = new URLSearchParams(location.search).get("run");
  const status = (r: (typeof state.runs)[number]) =>
    r.seats.find((s) => s.mine)?.status;
  const runs = mine.filter(
    (r) =>
      (!search.trim() ||
        `${r.direction} ${r.mode} ${r.stops.map((stop) => stop.label).join(" ")}`
          .toLowerCase()
          .includes(search.trim().toLowerCase())) &&
      (!serviceDate || localDay(r.starts) === serviceDate) &&
      (filter === "all" ||
        (filter === "upcoming"
          ? ["offered", "reserved", "dispatched"].includes(status(r) || "")
          : status(r) === filter)),
  );
  const pageCount = Math.max(1, Math.ceil(runs.length / 6));
  const currentPage = Math.min(page, pageCount - 1);
  return (
    <>
      <Heading
        eyebrow="Your individual bookings"
        title="Every journey. All here."
      >
        From your first offer to your last ride home. Follow each journey, one
        step at a time.
      </Heading>
      <nav className="ride-view-tabs" aria-label="Journey services">
        {[
          ["bookings", "My bookings", "#bookings"],
          ["returns", "Return schedule", "#returns"],
          ["advisor", "Compare with AI", "#campus-ai"],
        ]
          .filter(([key]) => LIVE || key === "bookings")
          .map(([key, label, hash]) => (
            <a
              key={key}
              href={hash}
              aria-current={view === key ? "page" : undefined}
              onClick={() => setView(key)}
            >
              {label}
            </a>
          ))}
      </nav>
      {LIVE && view === "advisor" && <AIAdvisor />}
      {LIVE && view === "returns" && <ReturnJourneys />}
      {view === "bookings" && (
        <>
          {LIVE && <PendingRequests />}
          <div className="trip-toolbar">
            <p>
              <b>{mine.length}</b> total bookings <span>·</span>{" "}
              {mine.filter((r) => status(r) === "completed").length} completed
            </p>
            <Link className="secondary" href="/student/plan">
              <Plus size={17} /> Plan new rides
            </Link>
          </div>
          <div className="segments filters">
            {["all", "upcoming", "completed", "cancelled", "unfulfilled"].map(
              (f) => (
                <button
                  key={f}
                  aria-pressed={filter === f}
                  onClick={() => setFilter(f)}
                >
                  {f}
                </button>
              ),
            )}
          </div>
          <div className="ride-search-row">
            <label className="field">
              Find a journey
              <input
                type="search"
                placeholder="Pickup, destination or ride type"
                value={search}
                onChange={(event) => setSearch(event.target.value)}
              />
            </label>
            <label className="field trip-date-filter">
              Service date
              <select
                value={serviceDate}
                onChange={(e) => setServiceDate(e.target.value)}
              >
                <option value="">All dates</option>
                {[...new Set(mine.map((r) => localDay(r.starts)))]
                  .sort()
                  .map((d) => (
                    <option key={d} value={d}>
                      {date(`${d}T12:00:00+03:00`)}
                    </option>
                  ))}
              </select>
            </label>
          </div>
          {runs.length === 0 && (
            <div className="empty-state">
              <span className="empty-icon">
                <Route size={30} />
              </span>
              <h2>A little room for your next journey.</h2>
              <p>
                {search || serviceDate || filter !== "all"
                  ? "No journeys match these filters."
                  : "Your planned rides will appear here."}
              </p>
              {(search || serviceDate || filter !== "all") && (
                <button
                  className="secondary"
                  onClick={() => {
                    setSearch("");
                    setServiceDate("");
                    setFilter("all");
                  }}
                >
                  Clear filters
                </button>
              )}
              <Link href="/student/plan" className="primary">
                Plan my commute
              </Link>
            </div>
          )}
          <div className="trip-list">
            {[...runs]
              .sort(
                (a, b) =>
                  Number(b.id === requested) - Number(a.id === requested) ||
                  Date.parse(a.starts) - Date.parse(b.starts),
              )
              .slice(currentPage * 6, currentPage * 6 + 6)
              .map((r) => (
                <RunCard key={r.id} run={r} />
              ))}
          </div>
          {pageCount > 1 && (
            <div className="table-pagination">
              <span>
                {runs.length} journeys · Page {currentPage + 1} of {pageCount}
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
                  disabled={currentPage === pageCount - 1}
                  onClick={() => setPage(currentPage + 1)}
                >
                  Next
                </button>
              </div>
            </div>
          )}
          {state.unserved.length > 0 && (
            <section className="unserved">
              <h2>Waiting for a feasible match</h2>
              {state.unserved.map((s) => (
                <div key={s.id}>
                  <b>
                    {s.serviceDate || DAYS[s.day]} · {s.direction}
                  </b>
                  <p>{s.reason}</p>
                </div>
              ))}
              <Link className="secondary" href="/student/plan">
                Edit and request another plan
              </Link>
            </section>
          )}
        </>
      )}
    </>
  );
}
function TopUp({ close }: { close: () => void }) {
  const [value, setValue] = useState("50");
  const [review, setReview] = useState(false);
  const { act, busy, error, notice, setError } = useAction();
  return (
    <form
      onSubmit={async (e) => {
        e.preventDefault();
        try {
          const amount = parseMoney(value);
          if (!review) {
            setReview(true);
            return;
          }
          if (await act({ type: "topup", amount }, "Simulated credit added."))
            close();
        } catch (e) {
          setError(String(e));
        }
      }}
    >
      <p>Simulated top-up — no real payment.</p>
      <div className="segments">
        {[10, 20, 50].map((n) => (
          <button
            type="button"
            key={n}
            aria-pressed={value === String(n)}
            onClick={() => {
              setValue(String(n));
              setReview(false);
            }}
          >
            {n} JOD
          </button>
        ))}
      </div>
      <label className="field">
        Amount in JOD
        <input
          autoFocus
          inputMode="decimal"
          value={value}
          onChange={(e) => {
            setValue(e.target.value);
            setReview(false);
          }}
        />
      </label>
      {review && (
        <p className="feedback">Add {value} JOD to your simulated balance?</p>
      )}
      <Feedback error={error} notice={notice} />
      <button className="primary wide" disabled={busy}>
        {busy
          ? "Saving…"
          : review
            ? "Confirm simulated top-up"
            : "Review top-up"}
      </button>
    </form>
  );
}
export function BalancePage() {
  const state = useCampus();
  const balance = wallet(state);
  const [filter, setFilter] = useState("ALL");
  const entries = state.ledger
    .filter(
      (e) =>
        e.studentId === (state.currentUser?.id || "lina") &&
        (filter === "ALL" || e.type === filter),
    )
    .slice()
    .reverse();
  return (
    <>
      <Heading eyebrow="Campus coins" title="Your budget stays yours.">
        Your coins cover Shared rides and Private returns. Outbound Private
        rides are paid separately in JOD.
      </Heading>
      <div className="wallet-layout">
        <section className="wallet-panel">
          <div className="wallet-brand">
            <b>
              campus<span>pass</span>
            </b>
            <Wallet size={23} />
          </div>
          <span>Available balance</span>
          <strong>{coinPrice(balance.available)}</strong>
          <div className="wallet-details">
            <div>
              <small>Reserved for rides</small>
              <b>{coinPrice(balance.held)}</b>
            </div>
            <div>
              <small>Total funded balance</small>
              <b>{coinPrice(balance.total)}</b>
            </div>
          </div>
          {LIVE ? (
            <p>
              Contact campus operations to add funds. Your balance updates after
              a received payment is recorded.
            </p>
          ) : (
            <>
              <Modal trigger="Top up balance" title="Add Campus Balance">
                {(close) => <TopUp close={close} />}
              </Modal>
              <p>Simulated credit · individual ride accounting</p>
            </>
          )}
        </section>
        <div className="balance-explainer">
          <span className="eyebrow">EVERY FILS, ACCOUNTED FOR</span>
          <h2>
            Simple from <br />
            top-up to drop-off.
          </h2>
          <div>
            <span>01</span>
            <p>
              <b>Add your ride credit</b>
              <small>Campus operations records your received funding.</small>
            </p>
          </div>
          <div>
            <span>02</span>
            <p>
              <b>Reserve an accepted fare</b>
              <small>Coins are reserved for that specific ride.</small>
            </p>
          </div>
          <div>
            <span>03</span>
            <p>
              <b>Pay when you arrive</b>
              <small>Completed trips appear in your activity.</small>
            </p>
          </div>
        </div>
      </div>
      <section className="ledger-section">
        <div className="section-title">
          <h2>Balance activity</h2>
          <span className="fine">
            {coinPrice(
              state.ledger
                .filter(
                  (e) =>
                    e.studentId === (state.currentUser?.id || "lina") &&
                    e.type === "CAPTURE",
                )
                .reduce((n, e) => n + e.amount, 0),
            )}{" "}
            captured on completed rides
          </span>
        </div>
        <div className="segments filters">
          {[
            ["ALL", "All"],
            ["TOP_UP", "Top-ups"],
            ["HOLD", "Reserved"],
            ["CAPTURE", "Rides"],
            ["RELEASE", "Releases"],
            ["REFUND", "Refunds"],
          ].map(([v, label]) => (
            <button
              key={v}
              aria-pressed={filter === v}
              onClick={() => setFilter(v)}
            >
              {label}
            </button>
          ))}
        </div>
        {entries.length === 0 ? (
          <div className="empty-state">
            <span className="empty-icon">
              <ReceiptText size={28} />
            </span>
            <h3>A clean slate.</h3>
            <p>
              Your top-ups, reservations and completed rides will appear here.
            </p>
          </div>
        ) : (
          <div className="ledger-list">
            {entries.map((e) => (
              <article key={e.id}>
                <div className={`ledger-icon ${e.type.toLowerCase()}`}>
                  {e.type === "TOP_UP" || e.type === "REFUND" ? (
                    <ArrowDownLeft size={19} />
                  ) : e.type === "CAPTURE" ? (
                    <ArrowUpRight size={19} />
                  ) : (
                    <ShieldCheck size={19} />
                  )}
                </div>
                <div>
                  <b>{e.note}</b>
                  <p>
                    {date(e.at)} {time(e.at)}
                    {e.mode && ` · ${e.mode}`}
                  </p>
                  <details className="transaction-reference">
                    <summary>Transaction reference</summary>
                    <small>
                      {e.id}
                      {e.seatId && ` · ${e.seatId} · ${e.runId} · ${e.quoteId}`}
                    </small>
                  </details>
                </div>
                <div className="ledger-amount">
                  <b>
                    {e.type === "CAPTURE"
                      ? "−"
                      : e.type === "TOP_UP" || e.type === "REFUND"
                        ? "+"
                        : ""}
                    {coinPrice(e.amount)}
                  </b>
                  <small>
                    {e.type === "HOLD"
                      ? "Reserved"
                      : e.type === "RELEASE"
                        ? "Available again"
                        : "Recorded"}
                  </small>
                </div>
              </article>
            ))}
          </div>
        )}
        <p className="fine">
          Available = total funded balance − outstanding reservations. Releases
          return held credit to your available funds.
        </p>
      </section>
    </>
  );
}
export { Planner } from "./planner";
