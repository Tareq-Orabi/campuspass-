import { useEffect, useRef, useState, type ReactNode } from "react";
import { Link, useLocation } from "wouter";
import {
  CalendarDays,
  Home,
  Wallet,
  Route,
  ChevronDown,
  RotateCcw,
  ShieldCheck,
  ArrowUpRight,
  Clock3,
  X,
  GraduationCap,
} from "lucide-react";
import { adapter, useAction, useCampus, useConnection } from "./adapter";
import {
  addMinutes,
  checkpoint,
  confirmationWindow,
  usesBalance,
  coinPrice,
  date,
  liveSeats,
  money,
  time,
  wallet,
  type VehicleRun,
} from "./domain";
import { JourneyMap, TripEndpoints } from "./ride-experience";
import { LIVE, AccountMenu, homeFor, useAccount, useRuntime } from "./account";
import { NotificationLink } from "./notification-center";
export function Feedback({ error, notice }: { error: string; notice: string }) {
  return (
    <>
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
    </>
  );
}
export function Shell({ children }: { children: ReactNode }) {
  const [path] = useLocation();
  const { user } = useAccount();
  const runtime = useRuntime();
  const connection = useConnection();
  const studentPage =
    path.startsWith("/student") || ["/plan", "/trips"].includes(path);
  const activePath =
    path === "/plan"
      ? "/student/plan"
      : path === "/trips"
        ? "/student/trips"
        : path;
  useEffect(() => {
    const title = path.includes("balance")
      ? "Campus Balance"
      : path.includes("plan")
        ? "Plan my commute"
        : path.includes("trips")
          ? "My rides"
          : path.includes("driver")
            ? "Captain workspace"
            : path.includes("operations")
              ? "Mobility Intelligence"
              : "Campus Pass";
    document.title = `${title} · Campus Pass`;
  }, [path]);
  const state = useCampus();
  const [menu, setMenu] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => setMenu(false), [path]);
  const links = [
    ["/student", "Today", Home],
    ["/student/plan", "Plan", CalendarDays],
    ["/student/trips", "Trips", Route],
    ["/student/balance", "Balance", Wallet],
  ] as const;
  return (
    <div
      className={`v3 ${path === "/" ? "marketing" : "workspace"} ${path === "/operations" ? "operations-workspace" : ""}`}
    >
      <a className="skip-link" href="#content">
        Skip to content
      </a>
      <div className="demo-strip">
        <span>
          {LIVE
            ? runtime.mode === "prototype"
              ? "PROTOTYPE · SAMPLE ACCOUNTS"
              : "CAMPUS PASS"
            : "Connected sandbox"}
        </span>
      </div>
      <header className="app-header">
        <Link href="/" className="wordmark">
          <span className="brand-symbol">
            <GraduationCap size={25} strokeWidth={1.7} />
          </span>
          <span>
            campus<span className="wordmark-light">pass</span>
            <small>JEENY CONCEPT / OCTAGRAM</small>
          </span>
        </Link>
        <nav
          className={`roles ${runtime.mode === "prototype" ? "prototype-workspaces" : ""}`}
          aria-label="Workspaces"
        >
          {[
            ["/student", "Student"],
            ["/driver", "Captain"],
            ["/operations", "Operations"],
          ]
            .filter(
              ([href]) =>
                !LIVE ||
                runtime.mode === "prototype" ||
                (user && href === homeFor(user.role)),
            )
            .map(([href, label]) => (
              <Link
                key={href}
                href={href}
                aria-current={
                  (href === "/student" ? studentPage : path.startsWith(href))
                    ? "page"
                    : undefined
                }
              >
                {label}
              </Link>
            ))}
        </nav>
        {LIVE ? (
          <>
            <NotificationLink />
            <AccountMenu />
          </>
        ) : (
          <div
            className="demo-menu"
            onKeyDown={(e) => {
              if (e.key === "Escape") setMenu(false);
            }}
          >
            <button
              className="quiet"
              onClick={() => setMenu(!menu)}
              aria-expanded={menu}
            >
              <span className="demo-avatar">LA</span> <span>Sandbox</span>{" "}
              <ChevronDown size={14} />
            </button>
            {menu && (
              <div className="menu-panel">
                <p>
                  {date(state.now)} · {time(state.now)} Amman
                </p>
                <p className="fine">
                  {state.clockMode === "test"
                    ? "Test clock active. Manage scenarios in Operations."
                    : "Connected to the booking server."}
                </p>
              </div>
            )}
          </div>
        )}
      </header>
      {studentPage && (
        <nav className="student-nav" aria-label="Student pages">
          {links.map(([href, label, Icon]) => (
            <Link
              key={href}
              href={href}
              aria-current={activePath === href ? "page" : undefined}
            >
              <Icon size={17} />
              {label}
            </Link>
          ))}
        </nav>
      )}
      <main
        id="content"
        className={path === "/" ? "landing-content" : "page-content"}
      >
        {error && <p role="alert">{error}</p>}
        {connection.message && (
          <div role="status" className="feedback warning">
            {connection.message}{" "}
            <button className="quiet" onClick={() => adapter.refresh()}>
              Reconnect
            </button>
          </div>
        )}
        {(LIVE || connection.loaded || path === "/") && children}
      </main>
      <footer className="app-footer">
        <span>Campus Pass · Octagram</span>
        <span>
          {LIVE
            ? runtime.mode === "prototype"
              ? "Interactive prototype · Sample accounts and ride data · No real payments or messages"
              : "Independent Jeeny-inspired campus service · Amman, Jordan"
            : "Independent Jeeny concept · Synthetic rides & credit"}
        </span>
      </footer>
      {studentPage && (
        <nav className="bottom-nav" aria-label="Mobile student navigation">
          {links.map(([href, label, Icon]) => (
            <Link
              key={href}
              href={href}
              aria-current={activePath === href ? "page" : undefined}
            >
              <Icon size={20} />
              <span>{label}</span>
            </Link>
          ))}
        </nav>
      )}
    </div>
  );
}
export function Heading({
  eyebrow,
  title,
  children,
  level = 1,
}: {
  eyebrow: string;
  title: string;
  level?: 1 | 2;
  children?: ReactNode;
}) {
  const Title = level === 1 ? "h1" : "h2";
  return (
    <div className="page-heading">
      <span className="eyebrow">{eyebrow}</span>
      <Title>{title}</Title>
      {children && <p className="muted">{children}</p>}
    </div>
  );
}
export function BalanceSummary() {
  const balance = wallet(useCampus());
  return (
    <Link href="/student/balance" className="balance-summary">
      <span className="balance-top">
        <Wallet size={20} />
        <ArrowUpRight size={19} />
      </span>
      <span>
        <small>Available Campus coins</small>
        <b>{coinPrice(balance.available)}</b>
      </span>
      <span className="balance-reserved">
        {coinPrice(balance.held)} reserved
      </span>
    </Link>
  );
}
export function Modal({
  title,
  children,
  trigger,
}: {
  title: string;
  children: (close: () => void) => ReactNode;
  trigger: string;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (open) {
      ref.current?.showModal();
      ref.current?.querySelector<HTMLInputElement>("input")?.focus();
    }
  }, [open]);
  return (
    <>
      <button className="primary" onClick={() => setOpen(true)}>
        {trigger}
      </button>
      <dialog
        ref={ref}
        className="modal"
        aria-label={title}
        onClose={() => setOpen(false)}
        onKeyDown={(event) => {
          if (event.key !== "Tab") return;
          const controls = Array.from(
            event.currentTarget.querySelectorAll<HTMLElement>(
              "button:not(:disabled), input:not(:disabled), select:not(:disabled), a[href]",
            ),
          );
          const first = controls[0];
          const last = controls.at(-1);
          if (event.shiftKey && document.activeElement === first) {
            event.preventDefault();
            last?.focus();
          } else if (!event.shiftKey && document.activeElement === last) {
            event.preventDefault();
            first?.focus();
          }
        }}
        onClick={(e) => {
          if (e.target === ref.current) ref.current.close();
        }}
      >
        <div className="modal-heading">
          <h2>{title}</h2>
          <button
            className="quiet"
            aria-label="Close dialog"
            onClick={() => ref.current?.close()}
          >
            <X size={21} />
          </button>
        </div>
        {open && children(() => ref.current?.close())}
      </dialog>
    </>
  );
}
export function RunCard({
  run,
  operator = false,
}: {
  run: VehicleRun;
  operator?: boolean;
}) {
  const state = useCampus(),
    { act, busy, error, notice } = useAction();
  const seat = (
    operator ? liveSeats(run)[0] || run.seats[0] : run.seats.find((s) => s.mine)
  )!;
  const [details, setDetails] = useState(false);
  const driver = state.drivers.find((d) => d.id === run.driverId);
  const phase =
    !operator && seat.status === "reserved"
      ? !seat.evening && run.confirmationPolicy !== "departure"
        ? "evening"
        : !seat.final
          ? "final"
          : null
      : null;
  const response = phase ? confirmationWindow(run, phase, state.now) : null;
  const payment = state.payments.find((p) => p.seatId === seat.id);
  const active = ["offered", "reserved", "dispatched"].includes(seat.status);
  return (
    <article
      id={`ride-${run.id}`}
      className={`run-card ${run.mode.toLowerCase()}`}
    >
      <div className="run-top">
        <span className="eyebrow">
          {date(run.starts)} ·{" "}
          {run.direction === "Outbound" ? "TO CAMPUS" : "FROM CAMPUS"}
        </span>
        <span className={`status status-${seat.status}`}>
          {seat.status === "reserved" ? "Reserved" : seat.status}
        </span>
      </div>
      <div className="run-title">
        <div>
          <h2>
            {time(seat.pickup)}{" "}
            <span>
              {run.direction === "Outbound" ? "to campus" : "back home"}
            </span>
          </h2>
          <p>
            Campus {run.mode === "SHARED" ? "Shared" : "Private"} ·{" "}
            {run.timing === "FLEX"
              ? `Pickup until ${time(seat.windowEnd)}`
              : "Set pickup time"}
          </p>
        </div>
        <div className="run-price">
          <b>
            {usesBalance(run)
              ? coinPrice(seat.offer.fare)
              : money(seat.offer.fare)}
          </b>
          <small>
            {!usesBalance(run)
              ? payment?.status === "paid"
                ? "Paid to captain"
                : payment?.status === "due"
                  ? "Payment due to captain"
                  : "Pay per ride in JOD"
              : seat.offer.acceptedAt
                ? "Accepted price protected"
                : "From Campus Balance"}
          </small>
        </div>
      </div>
      <TripEndpoints run={run} seat={seat} />
      <div className="run-facts">
        <span>
          {run.direction === "Outbound"
            ? "Reach campus by"
            : "Estimated arrival"}{" "}
          <b>{time(run.direction === "Outbound" ? seat.deadline : run.ends)}</b>
        </span>
        <span>
          {run.driverAccepted ? "Captain" : "Captain pending"}{" "}
          <b>{driver?.name || "Being assigned"}</b>
        </span>
        {run.mode === "SHARED" && (
          <span>
            <b>{liveSeats(run).length}</b> students
          </span>
        )}
      </div>
      {active && (
        <div className="confirmation-steps" aria-label="Your attendance checks">
          {(run.confirmationPolicy === "departure"
            ? (["final"] as const)
            : (["evening", "final"] as const)
          ).map((kind, i) => {
            const w = confirmationWindow(run, kind, state.now);
            return (
              <div
                key={kind}
                data-done={!!seat[kind]}
                data-current={phase === kind && w.available}
              >
                <span>{seat[kind] ? "✓" : i + 1}</span>
                <div>
                  <b>
                    {kind === "evening"
                      ? "Night-before check"
                      : "Ready for pickup"}
                  </b>
                  <small>
                    {seat[kind]
                      ? `Confirmed at ${time(seat[kind]!)}`
                      : `${date(w.opens)} · ${time(w.opens)}–${time(w.closes)}`}
                  </small>
                </div>
              </div>
            );
          })}
        </div>
      )}
      {response && !response.available && (
        <p className="next-action-note">
          <Clock3 size={17} />
          Next check opens {date(response.opens)} at {time(response.opens)}.
          This page updates automatically.
        </p>
      )}
      {seat.status === "reserved" && seat.final && (
        <p className="feedback success">
          You’re ready.{" "}
          {run.arrivedAt
            ? "Your captain is at the pickup point."
            : "Wait at your meeting point for your captain."}
        </p>
      )}
      {seat.status === "unfulfilled" && (
        <p className="feedback warning">{run.notices.at(-1)}</p>
      )}
      <div className="actions">
        {!operator && seat.status === "offered" && (
          <button
            className="primary"
            disabled={busy || !["offered", "accepted"].includes(run.status)}
            onClick={() =>
              act(
                { type: "accept", seatId: seat.id },
                !usesBalance(run)
                  ? "Reserved. Pay your captain after the ride."
                  : "Seat reserved. Your fare is held until completion.",
              )
            }
          >
            {busy ? "Reserving… " : "Reserve for "}
            {usesBalance(run)
              ? coinPrice(seat.offer.fare)
              : money(seat.offer.fare)}
          </button>
        )}
        {phase && (
          <button
            className="primary"
            disabled={busy || !response?.available}
            onClick={() =>
              act(
                { type: phase, seatId: seat.id },
                phase === "evening"
                  ? "Confirmed for tomorrow. We’ll show your next check 15 minutes before pickup."
                  : "You’re ready for pickup.",
              )
            }
          >
            {busy
              ? "Saving confirmation…"
              : phase === "evening"
                ? "Confirm tomorrow’s ride"
                : "I’m ready for pickup"}
          </button>
        )}
        <button
          className="quiet"
          aria-expanded={details}
          onClick={() => setDetails(!details)}
        >
          Journey details <ChevronDown size={15} />
        </button>
      </div>
      {details && (
        <div className="run-details">
          <JourneyMap run={run} />
          {driver && (
            <p>
              <b>{driver.name}</b> · {driver.plate} · {driver.capacity}{" "}
              passenger seats
            </p>
          )}
          <p>
            Your pickup · {run.stops.find((s) => s.seatId === seat.id)?.label}
          </p>
          <p>Your arrival · {run.stops.at(-1)?.label}</p>
          <p className="fine">
            Cancel before{" "}
            {time(
              addMinutes(
                run.starts,
                run.confirmationPolicy === "departure" ? -5 : -15,
              ),
            )}{" "}
            on {date(run.starts)}.{" "}
            {usesBalance(run)
              ? "Unused reserved funds return to your available balance."
              : "An uncompleted ride has no charge."}
          </p>
          {["offered", "reserved"].includes(seat.status) && (
            <button
              className="danger-link"
              disabled={
                busy ||
                Date.parse(state.now) >=
                  Date.parse(
                    addMinutes(
                      run.starts,
                      run.confirmationPolicy === "departure" ? -5 : -15,
                    ),
                  )
              }
              onClick={() =>
                act(
                  { type: "cancel", seatId: seat.id },
                  "Your seat is cancelled.",
                )
              }
            >
              {operator ? "Cancel this passenger’s seat" : "Cancel my seat"}
            </button>
          )}
          {operator && seat.status === "completed" && !seat.refunded && (
            <button
              className="secondary"
              disabled={busy}
              onClick={() =>
                act({ type: "refund", seatId: seat.id }, "Refund recorded.")
              }
            >
              Record service refund
            </button>
          )}
        </div>
      )}
      <Feedback error={error} notice={notice} />
    </article>
  );
}

export function WorkspaceSkeleton() {
  return (
    <div
      className="workspace-skeleton"
      role="status"
      aria-label="Loading your workspace"
    >
      <div className="skeleton-heading" />
      <div className="skeleton-line" />
      <div className="skeleton-grid">
        <div />
        <div />
        <div />
      </div>
      <div className="skeleton-panel" />
      <span>Getting your campus day ready…</span>
    </div>
  );
}
