import { useEffect, useRef, useState } from "react";
import { useLocation } from "wouter";
import {
  Check,
  CalendarDays,
  GraduationCap,
  Home,
  ShieldCheck,
  Clock3,
} from "lucide-react";
import { useAction, useCampus } from "./adapter";
import { useCampusLocation } from "./account";
import { BalanceSummary, Feedback, Heading } from "./components";
import {
  DAYS,
  defaultPlan,
  nextStart,
  localDay,
  planDates,
  validatePlan,
  validatePlace,
  type DayPlan,
  type WeeklyPlan,
} from "./domain";
import { CarArt } from "./visuals";
import { LocationPicker } from "./location-picker";
const steps = [
  "Your route",
  "Your schedule",
  "Your ride",
  "Your timing",
  "Review",
];
const draftKey = "campus-plan-draft-v5";
function initialDraft(now: string): WeeklyPlan {
  try {
    const saved = JSON.parse(sessionStorage.getItem(draftKey) || "null");
    if (
      saved?.days?.length === 5 &&
      saved.startDate >= localDay(now) &&
      ["WEEK", "MONTH"].includes(saved.period) &&
      ["SHARED", "PRIVATE"].includes(saved.mode) &&
      ["STANDARD", "FLEX"].includes(saved.timing) &&
      saved.days.every(
        (d: DayPlan, i: number) =>
          d.day === i &&
          typeof d.outbound === "boolean" &&
          typeof d.back === "boolean" &&
          [d.pickup, d.deadline, d.returnPickup, d.returnDeadline].every(
            (v) => typeof v === "string" && /^([01]\d|2[0-3]):[0-5]\d$/.test(v),
          ),
      )
    ) {
      planDates(saved);
      if (saved.pickupLocation) validatePlace(saved.pickupLocation);
      if (saved.returnLocation) validatePlace(saved.returnLocation);
      return saved;
    }
  } catch {
    /* Start a fresh draft. */
  }
  return {
    ...defaultPlan(),
    startDate: nextStart(now),
    area: "",
    meeting: "",
    returnArea: "",
  };
}
export function Planner() {
  const state = useCampus();
  const campus = useCampusLocation();
  const [plan, setPlan] = useState<WeeklyPlan>(() => {
    const draft = initialDraft(state.now);
    const mode = new URLSearchParams(window.location.search).get("mode");
    return mode === "SHARED" || mode === "PRIVATE" ? { ...draft, mode } : draft;
  });
  const [step, setStep] = useState(0),
    [selectedDay, setSelectedDay] = useState(0),
    [sameReturn, setSameReturn] = useState(
      () =>
        !plan.returnLocation ||
        (plan.pickupLocation?.lat === plan.returnLocation.lat &&
          plan.pickupLocation?.lng === plan.returnLocation.lng &&
          plan.pickupLocation?.label === plan.returnLocation.label),
    );
  const [, navigate] = useLocation();
  const { act, busy, error, notice, setError } = useAction();
  const title = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    try {
      sessionStorage.setItem(draftKey, JSON.stringify(plan));
    } catch {
      /* Draft remains in memory. */
    }
  }, [plan]);
  function update(patch: Partial<WeeklyPlan>) {
    setPlan((previous) => {
      const p = { ...previous, ...patch };
      const duration =
        (p.mode === "SHARED" ? 35 : 30) + (p.timing === "FLEX" ? p.flex : 0);
      p.days = p.days.map((d) => {
        const [h, m] = d.returnPickup.split(":").map(Number);
        const end = h * 60 + m + duration;
        return {
          ...d,
          returnDeadline: `${String(Math.floor(end / 60) % 24).padStart(2, "0")}:${String(end % 60).padStart(2, "0")}`,
        };
      });
      return p;
    });
  }
  const day = plan.days[selectedDay];
  const changeDay = (patch: Partial<DayPlan>) =>
    update({
      days: plan.days.map((d) =>
        d.day === selectedDay ? { ...d, ...patch } : d,
      ),
    });
  let journeys = 0;
  try {
    journeys = planDates(plan).reduce(
      (n, x) => n + Number(x.schedule.outbound) + Number(x.schedule.back),
      0,
    );
  } catch {
    /* Invalid date is explained on continue. */
  }
  function validate(stage: number) {
    validatePlace(plan.pickupLocation);
    validatePlace(plan.returnLocation);
    if (stage >= 1) {
      if (plan.startDate! < localDay(state.now))
        throw new Error("Choose a future service period.");
      validatePlan({
        ...plan,
        sharedConsent: stage < 2 ? true : plan.sharedConsent,
        flexConsent: stage < 3 ? true : plan.flexConsent,
      });
    }
  }
  function move(target: number) {
    setError("");
    try {
      if (target > step) validate(target - 1);
      setStep(target);
      requestAnimationFrame(() => title.current?.focus());
    } catch (e) {
      setError((e as Error).message);
    }
  }
  async function next() {
    if (step < 4) {
      move(step + 1);
      return;
    }
    try {
      validate(4);
      if (
        await act(
          { type: "plan", plan },
          state.live
            ? "Plan submitted. Operations will prepare your ride offers."
            : "Your journeys are ready to review.",
        )
      ) {
        sessionStorage.removeItem(draftKey);
        navigate("/student/trips");
      }
    } catch (e) {
      setError((e as Error).message);
    }
  }
  return (
    <>
      <Heading
        eyebrow="YOUR COMMUTE, YOUR RHYTHM"
        title="Let's find your way there."
      >
        A clear route. A schedule that fits. Five small steps.
      </Heading>
      <ol className="wizard-steps">
        {steps.map((label, i) => (
          <li key={label} data-complete={i < step}>
            <button
              onClick={() => move(i)}
              disabled={busy}
              aria-current={i === step ? "step" : undefined}
            >
              <span>
                {i < step ? (
                  <Check size={15} />
                ) : (
                  String(i + 1).padStart(2, "0")
                )}
              </span>
              <b>{label}</b>
            </button>
          </li>
        ))}
      </ol>
      <div className="planner-layout">
        <section className="wizard-body">
          <div className="wizard-section-title">
            <span className="eyebrow">STEP {step + 1} OF 5</span>
            <h2 ref={title} tabIndex={-1}>
              {
                [
                  "Where does your day begin?",
                  "Plan a week. Or your whole month.",
                  "Find your kind of ride.",
                  "Right on time, or a little flexible?",
                  "Everything in its place.",
                ][step]
              }
            </h2>
          </div>
          <div key={step} className="step-content">
            {step === 0 && (
              <>
                <p className="muted">
                  Choose an exact meeting point. Your captain will use this pin.
                </p>
                <LocationPicker
                  label="Pickup location"
                  value={plan.pickupLocation}
                  onChange={(place) =>
                    update({
                      pickupLocation: place,
                      area: place.label,
                      meeting: "Pinned pickup",
                      ...(sameReturn
                        ? { returnLocation: place, returnArea: place.label }
                        : {}),
                    })
                  }
                />
                <div className="campus-destination">
                  <GraduationCap />
                  <div>
                    <b>{campus.label}</b>
                    <p>Your campus destination · Al-Salt Road</p>
                  </div>
                </div>
                <p className="return-search-note">
                  <Home size={18} /> Back home is included from the start. Set
                  your finish time on the next step; we search one hour before
                  it.
                </p>
                <label className="check-field">
                  <input
                    type="checkbox"
                    checked={sameReturn}
                    onChange={(e) => {
                      setSameReturn(e.target.checked);
                      if (e.target.checked && plan.pickupLocation)
                        update({
                          returnLocation: plan.pickupLocation,
                          returnArea: plan.pickupLocation.label,
                        });
                    }}
                  />
                  Return to my pickup location
                </label>
                {!sameReturn && (
                  <LocationPicker
                    label="Return destination"
                    value={plan.returnLocation}
                    onChange={(place) =>
                      update({ returnLocation: place, returnArea: place.label })
                    }
                  />
                )}
              </>
            )}
            {step === 1 && (
              <>
                <div className="segments period-choice">
                  {(["WEEK", "MONTH"] as const).map((period) => (
                    <button
                      aria-pressed={plan.period === period}
                      key={period}
                      onClick={() => {
                        let startDate = nextStart(state.now);
                        if (period === "MONTH") {
                          const d = new Date(
                            `${localDay(state.now)}T00:00:00Z`,
                          );
                          d.setUTCMonth(d.getUTCMonth() + 1, 1);
                          startDate = d.toISOString().slice(0, 10);
                        }
                        update({ period, startDate });
                      }}
                    >
                      {period === "WEEK" ? "One week" : "One month"}
                    </button>
                  ))}
                </div>
                <label className="field">
                  {plan.period === "MONTH" ? "Service month" : "Week starting"}
                  <input
                    type={plan.period === "MONTH" ? "month" : "date"}
                    value={
                      plan.period === "MONTH"
                        ? plan.startDate?.slice(0, 7)
                        : plan.startDate
                    }
                    min={
                      plan.period === "MONTH"
                        ? localDay(state.now).slice(0, 7)
                        : localDay(state.now)
                    }
                    onChange={(e) =>
                      update({
                        startDate:
                          plan.period === "MONTH"
                            ? e.target.value + "-01"
                            : e.target.value,
                      })
                    }
                  />
                </label>
                <p className="fine">
                  {plan.period === "MONTH"
                    ? "Your selected weekdays repeat through this calendar month."
                    : "Your selected weekdays run once in this seven-day period."}{" "}
                  {journeys} journeys selected.
                </p>
                <div
                  className="day-tabs"
                  role="tablist"
                  aria-label="Service weekdays"
                >
                  {DAYS.map((label, i) => (
                    <button
                      key={label}
                      role="tab"
                      aria-selected={selectedDay === i}
                      onClick={() => setSelectedDay(i)}
                    >
                      <b>{label.slice(0, 3)}</b>
                      <small>
                        {plan.days[i].outbound || plan.days[i].back
                          ? `${Number(plan.days[i].outbound) + Number(plan.days[i].back)} rides`
                          : "Off"}
                      </small>
                    </button>
                  ))}
                </div>
                <div className="direction-grid">
                  <section
                    className={`direction-panel ${day.outbound ? "enabled" : ""}`}
                  >
                    <div className="direction-heading">
                      <GraduationCap />
                      <div>
                        <span className="eyebrow">TO CAMPUS</span>
                        <h3>Start your day</h3>
                      </div>
                      <input
                        aria-label={`${DAYS[selectedDay]} to campus`}
                        type="checkbox"
                        checked={day.outbound}
                        onChange={(e) =>
                          changeDay({
                            outbound: e.target.checked,
                            back: e.target.checked,
                          })
                        }
                      />
                    </div>
                    <p>{plan.pickupLocation?.label} → AAU</p>
                    <fieldset disabled={!day.outbound}>
                      <label className="field">
                        Pick me up at
                        <input
                          type="time"
                          value={day.pickup}
                          onChange={(e) =>
                            changeDay({ pickup: e.target.value })
                          }
                        />
                      </label>
                      <label className="field">
                        I need to reach campus by
                        <input
                          type="time"
                          value={day.deadline}
                          onChange={(e) =>
                            changeDay({ deadline: e.target.value })
                          }
                        />
                      </label>
                    </fieldset>
                  </section>
                  <section
                    className={`direction-panel return ${day.back ? "enabled" : ""}`}
                  >
                    <div className="direction-heading">
                      <Home />
                      <div>
                        <span className="eyebrow">FROM CAMPUS</span>
                        <h3>Head back home</h3>
                      </div>
                      <input
                        aria-label={`${DAYS[selectedDay]} from campus`}
                        type="checkbox"
                        checked={day.back}
                        onChange={(e) => changeDay({ back: e.target.checked })}
                      />
                    </div>
                    <p>AAU → {plan.returnLocation?.label}</p>
                    <fieldset disabled={!day.back}>
                      <label className="field">
                        My classes finish at
                        <input
                          type="time"
                          value={day.returnPickup}
                          onChange={(e) =>
                            changeDay({ returnPickup: e.target.value })
                          }
                        />
                      </label>
                      <div className="timing-note">
                        <Clock3 size={17} />
                        <span>
                          Estimated arrival around <b>{day.returnDeadline}</b>
                          <small>
                            We search for your ride one hour before this time.
                          </small>
                        </span>
                      </div>
                    </fieldset>
                  </section>
                </div>
                <button
                  className="quiet"
                  onClick={() =>
                    update({
                      days: plan.days.map((d) => ({ ...day, day: d.day })),
                    })
                  }
                >
                  Use this schedule for all weekdays
                </button>
              </>
            )}
            {step === 2 && (
              <>
                <div className="ride-options">
                  {(["SHARED", "PRIVATE"] as const).map((mode) => (
                    <button
                      className={`ride-option ${plan.mode === mode ? "selected" : ""}`}
                      aria-pressed={plan.mode === mode}
                      key={mode}
                      onClick={() => update({ mode })}
                    >
                      <span className="choice-check">
                        {plan.mode === mode && <Check size={16} />}
                      </span>
                      <CarArt shared={mode === "SHARED"} />
                      <span className="eyebrow">CAMPUS {mode}</span>
                      <h3>
                        {mode === "SHARED"
                          ? "A little company."
                          : "Your own space."}
                      </h3>
                      <p>
                        {mode === "SHARED"
                          ? "Share a compatible route with 2–4 students. See your exact fare before reserving."
                          : "A car for your journey. Outbound rides use JOD; return rides use coins."}
                      </p>
                    </button>
                  ))}
                </div>
                {plan.mode === "SHARED" ? (
                  <>
                    <div className="soft-note">
                      <ShieldCheck size={19} />
                      <p>
                        We arrange the group and calculate the fare. Your
                        accepted price stays protected if the group changes.
                      </p>
                    </div>
                    <label className="check-field">
                      <input
                        type="checkbox"
                        checked={plan.sharedConsent}
                        onChange={(e) =>
                          update({ sharedConsent: e.target.checked })
                        }
                      />
                      I’m happy to share the route and review its stops before
                      reserving.
                    </label>
                  </>
                ) : (
                  <div className="soft-note">
                    <ShieldCheck size={19} />
                    <p>
                      Outbound rides are paid in JOD. Returns use Campus coins.
                      Your quoted fare is shown before you reserve.
                    </p>
                  </div>
                )}
              </>
            )}
            {step === 3 && (
              <>
                <div className="timing-options">
                  {(["STANDARD", "FLEX"] as const).map((timing) => (
                    <button
                      className={`timing-option ${plan.timing === timing ? "selected" : ""}`}
                      aria-pressed={plan.timing === timing}
                      key={timing}
                      onClick={() => update({ timing })}
                    >
                      <Clock3 />
                      <h3>
                        {timing === "STANDARD"
                          ? "Set pickup time"
                          : "Flexible pickup"}
                      </h3>
                      <p>
                        {timing === "STANDARD"
                          ? "Keep the time in your schedule."
                          : "Allow a small window to fit the route."}
                      </p>
                    </button>
                  ))}
                </div>
                {plan.timing === "FLEX" && (
                  <>
                    <label className="field">
                      Pickup window
                      <select
                        value={plan.flex}
                        onChange={(e) =>
                          update({ flex: Number(e.target.value) })
                        }
                      >
                        {[10, 15, 20].map((n) => (
                          <option key={n} value={n}>
                            {n} minutes
                          </option>
                        ))}
                      </select>
                    </label>
                    <label className="check-field">
                      <input
                        type="checkbox"
                        checked={plan.flexConsent}
                        onChange={(e) =>
                          update({ flexConsent: e.target.checked })
                        }
                      />
                      I can be ready throughout this window. My campus arrival
                      time still applies.
                    </label>
                  </>
                )}
                <div className="confirmation-explainer">
                  <h3>Two quick checks. A smoother pickup.</h3>
                  <div>
                    <span>1</span>
                    <p>
                      <b>The night before</b>Confirm between 18:00 and 22:00,
                      Amman time.
                    </p>
                  </div>
                  <div>
                    <span>2</span>
                    <p>
                      <b>15 minutes before pickup</b>Your “I’m ready” check
                      opens. Respond within 10 minutes.
                    </p>
                  </div>
                  <p className="fine">
                    Your ride page updates automatically. Missing a check
                    releases the reservation without charging for the ride.
                  </p>
                </div>
              </>
            )}
            {step === 4 && (
              <>
                <div className="review-route">
                  <GraduationCap />
                  <div>
                    <span className="eyebrow">YOUR ROUTE</span>
                    <h3>{plan.pickupLocation?.label} → AAU</h3>
                    <p>Return to {plan.returnLocation?.label}</p>
                  </div>
                </div>
                <div className="review-facts">
                  <div>
                    <small>Schedule</small>
                    <b>
                      {plan.period === "MONTH" ? "Calendar month" : "One week"}
                    </b>
                    <span>
                      {plan.startDate} · {journeys} journeys
                    </span>
                  </div>
                  <div>
                    <small>Ride</small>
                    <b>
                      Campus {plan.mode === "PRIVATE" ? "Private" : "Shared"}
                    </b>
                    <span>
                      {plan.mode === "PRIVATE"
                        ? "JOD outbound · coins for returns"
                        : "Reserve from Campus coins"}
                    </span>
                  </div>
                  <div>
                    <small>Timing</small>
                    <b>
                      {plan.timing === "FLEX"
                        ? `${plan.flex}-minute window`
                        : "Set pickup time"}
                    </b>
                    <span>Two checks outbound · one for same-day returns</span>
                  </div>
                </div>
                {plan.days
                  .filter((d) => d.outbound || d.back)
                  .map((d) => (
                    <div className="review-day" key={d.day}>
                      <b>{DAYS[d.day]}</b>
                      <span>{d.outbound && `To campus ${d.pickup}`}</span>
                      <span>{d.back && `From campus ${d.returnPickup}`}</span>
                    </div>
                  ))}
                <p className="fine">
                  Review each matched journey and its exact fare next. Creating
                  a plan does not charge you.
                </p>
              </>
            )}
          </div>
          <Feedback error={error} notice={notice} />
          <div className="wizard-actions">
            {step > 0 && (
              <button
                className="secondary"
                disabled={busy}
                onClick={() => move(step - 1)}
              >
                Back
              </button>
            )}
            <button className="primary" disabled={busy} onClick={next}>
              {busy
                ? "Saving your plan…"
                : step === 4
                  ? "Find my journeys"
                  : "Continue"}
            </button>
          </div>
        </section>
        <aside className="planner-aside">
          <div className="side-note">
            <CalendarDays />
            <h3>Your commute, at a glance.</h3>
            <div className="summary-line">
              <span>
                {plan.period === "MONTH" ? "This month" : "This week"}
              </span>
              <b>{journeys} journeys</b>
            </div>
            <div className="summary-line">
              <span>Ride style</span>
              <b>{plan.mode === "PRIVATE" ? "Private" : "Shared"}</b>
            </div>
            <p className="fine">
              Go to campus, return home, or choose just one direction on any
              day.
            </p>
          </div>
          {step >= 2 && plan.mode === "SHARED" && <BalanceSummary />}
          {step >= 2 && plan.mode === "PRIVATE" && (
            <div className="side-note">
              <ShieldCheck />
              <h3>Pay as you ride.</h3>
              <p>
                Outbound fares are paid to your captain in JOD. Return fares use
                Campus coins and are shown before you reserve.
              </p>
            </div>
          )}
        </aside>
      </div>
    </>
  );
}
