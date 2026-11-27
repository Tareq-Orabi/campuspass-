import test from "node:test";
import assert from "node:assert/strict";
import {
  addMinutes,
  planDates,
  validatePlace,
  advanceTime,
  checkpoint,
  confirmationWindow,
  validatePlanStep,
  defaultPlan,
  liveSeats,
  parseMoney,
  seed,
  selectDriver,
  tierFare,
  transition,
  validatePlan,
  wallet,
  type Command,
  type DemoState,
} from "./domain";
import { compareScenario, economics } from "./analysis";
let key = 0;
const apply = (s: DemoState, c: Command) => transition(s, c, `test-${++key}`);
function planned(mode: "PRIVATE" | "SHARED" = "SHARED", fund = 50000) {
  let s = seed();
  if (fund) s = apply(s, { type: "topup", amount: fund });
  const plan = defaultPlan();
  plan.mode = mode;
  plan.sharedConsent = true;
  plan.days[0].back = false;
  return apply(s, { type: "plan", plan });
}
function accepted(mode: "PRIVATE" | "SHARED" = "SHARED", fund = 50000) {
  let s = planned(mode, fund);
  s = apply(s, { type: "driverAccept", runId: s.runs[0].id });
  return apply(s, { type: "accept", seatId: s.runs[0].seats[0].id });
}
function ready(mode: "PRIVATE" | "SHARED" = "SHARED") {
  let s = accepted(mode);
  s = apply(s, { type: "clock", now: checkpoint(s.runs[0], "evening") });
  for (const seat of s.runs[0].seats)
    s = apply(s, { type: "evening", seatId: seat.id });
  s = apply(s, { type: "clock", now: checkpoint(s.runs[0], "final") });
  for (const seat of s.runs[0].seats)
    s = apply(s, { type: "final", seatId: seat.id });
  return apply(s, { type: "arrive", runId: s.runs[0].id });
}
function completed(mode: "PRIVATE" | "SHARED" = "SHARED") {
  let s = ready(mode);
  s = apply(s, { type: "dispatch", runId: s.runs[0].id });
  for (const seat of s.runs[0].seats) {
    s = apply(s, { type: "clock", now: seat.pickup });
    s = apply(s, { type: "pickup", runId: s.runs[0].id, seatId: seat.id });
  }
  s = apply(s, { type: "clock", now: checkpoint(s.runs[0], "arrival") });
  return apply(s, { type: "complete", runId: s.runs[0].id });
}
test("tier table and exact decimal parser", () => {
  assert.deepEqual([1, 2, 3, 4].map(tierFare), [4000, 3000, 2500, 2000]);
  assert.equal(parseMoney("2.005"), 2005);
  for (const v of ["-2", "0", "1.0001", "Infinity", "1e3", ""])
    assert.throws(() => parseMoney(v));
});
test("topup duplicates and conflicting keys", () => {
  const s = transition(seed(), { type: "topup", amount: 50000 }, "same");
  assert.equal(transition(s, { type: "topup", amount: 50000 }, "same"), s);
  assert.throws(() => transition(s, { type: "topup", amount: 2000 }, "same"));
  assert.deepEqual(wallet(s), { total: 50000, held: 0, available: 50000 });
});
test("invalid funding is atomic", () => {
  const s = seed();
  for (const amount of [-1, 0, 1.3, NaN, Infinity, 1000001])
    assert.throws(() => apply(s, { type: "topup", amount }));
  assert.equal(s.ledger.length, 0);
});
test("student can reserve while captain acceptance is pending", () => {
  const s = planned();
  const next = apply(s, { type: "accept", seatId: s.runs[0].seats[0].id });
  assert.equal(wallet(next).held, 2000);
  assert.equal(next.runs[0].driverAccepted, undefined);
});
test("insufficient funds does not create a hold", () => {
  let s = planned("SHARED", 1000);
  s = apply(s, { type: "driverAccept", runId: s.runs[0].id });
  assert.throws(
    () => apply(s, { type: "accept", seatId: s.runs[0].seats[0].id }),
    /Insufficient/,
  );
  assert.equal(wallet(s).available, 1000);
});
test("shared reservation and duplicate requests hold once", () => {
  let s = accepted();
  const seat = s.runs[0].seats[0];
  s = apply(s, { type: "accept", seatId: seat.id });
  assert.deepEqual(wallet(s), { total: 50000, held: 2000, available: 48000 });
});
test("Shared complete captures once and pays one captain", () => {
  let s = completed();
  s = apply(s, { type: "complete", runId: s.runs[0].id });
  assert.deepEqual(wallet(s), { total: 48000, held: 0, available: 48000 });
  assert.equal(s.payouts.length, 1);
  assert.equal(s.payouts[0].amount, 6800);
  assert.equal(s.ledger.filter((e) => e.type === "CAPTURE").length, 4);
});
test("Private journey has independent 4 JOD fare and payout", () => {
  const s = completed("PRIVATE");
  assert.equal(wallet(s).total, 50000);
  assert.equal(s.payments[0].status, "due");
  const paid = apply(s, { type: "payPrivate", runId: s.runs[0].id });
  assert.equal(s.runs[0].seats.length, 1);
  assert.equal(paid.payouts[0].amount, 3600);
});
test("serialized reload preserves idempotency and state", () => {
  const s = JSON.parse(JSON.stringify(completed())) as DemoState;
  const next = apply(s, { type: "complete", runId: s.runs[0].id });
  assert.equal(next.payouts.length, 1);
  assert.equal(wallet(next).total, 48000);
});
test("refund ties to completed seat and happens once", () => {
  let s = completed();
  const seatId = s.runs[0].seats[0].id;
  s = apply(s, { type: "refund", seatId });
  s = apply(s, { type: "refund", seatId });
  assert.equal(wallet(s).total, 50000);
  assert.equal(s.ledger.filter((e) => e.type === "REFUND").length, 1);
  assert.equal(s.payouts.length, 1);
});
test("refund requires capture", () => {
  const s = accepted();
  assert.throws(() =>
    apply(s, { type: "refund", seatId: s.runs[0].seats[0].id }),
  );
});
test("early cancellation releases only once", () => {
  let s = accepted();
  const seatId = s.runs[0].seats[0].id;
  s = apply(s, { type: "cancel", seatId });
  s = apply(s, { type: "cancel", seatId });
  assert.deepEqual(wallet(s), { total: 50000, held: 0, available: 50000 });
});
test("missing final confirmations block dispatch", () => {
  let s = ready();
  s.runs[0].seats[0].final = undefined;
  assert.throws(
    () => apply(s, { type: "dispatch", runId: s.runs[0].id }),
    /Every passenger/,
  );
});
test("another passenger missing final blocks whole unconfirmed run", () => {
  let s = ready();
  s.runs[0].seats[1].final = undefined;
  assert.throws(
    () => apply(s, { type: "dispatch", runId: s.runs[0].id }),
    /Every passenger/,
  );
});
test("early and late confirmation windows reject", () => {
  let s = accepted();
  assert.throws(
    () => apply(s, { type: "evening", seatId: s.runs[0].seats[0].id }),
    /window/,
  );
  s = apply(s, {
    type: "clock",
    now: addMinutes(checkpoint(s.runs[0], "evening"), 241),
  });
  assert.throws(
    () => apply(s, { type: "evening", seatId: s.runs[0].seats[0].id }),
    /Reserve/,
  );
});
test("completion requires ordered passenger pickups", () => {
  let s = ready();
  s = apply(s, { type: "dispatch", runId: s.runs[0].id });
  s = apply(s, { type: "clock", now: s.runs[0].ends });
  assert.throws(
    () => apply(s, { type: "complete", runId: s.runs[0].id }),
    /every confirmed/,
  );
  assert.throws(
    () =>
      apply(s, {
        type: "pickup",
        runId: s.runs[0].id,
        seatId: s.runs[0].seats[2].id,
      }),
    /ordered/,
  );
});
test("expired quotes release fixture holds and block acceptance", () => {
  let s = planned();
  s = apply(s, {
    type: "clock",
    now: addMinutes(s.runs[0].seats[0].offer.expires, 1),
  });
  assert.equal(s.runs[0].status, "unfulfilled");
  assert.equal(wallet(s, "b").held, 0);
  assert.throws(() =>
    apply(s, { type: "accept", seatId: s.runs[0].seats[0].id }),
  );
});
test("missed dispatch releases held balance", () => {
  let s = accepted();
  s = apply(s, { type: "clock", now: addMinutes(s.runs[0].starts, 1) });
  assert.equal(wallet(s).available, 50000);
  assert.equal(s.runs[0].status, "unfulfilled");
});
test("clock cannot reverse economic history", () => {
  const s = completed();
  assert.throws(() => apply(s, { type: "clock", now: seed().now }));
});
test("single Shared applicant is unserved with no private conversion", () => {
  let s = seed();
  const plan = defaultPlan();
  plan.sharedConsent = true;
  s = apply(s, { type: "plan", plan, sparse: true });
  assert.equal(s.runs.length, 0);
  assert.equal(s.unserved.length, 2);
});
test("outbound and return occupancies and quotes are independent", () => {
  let s = seed();
  const plan = defaultPlan();
  plan.sharedConsent = true;
  s = apply(s, { type: "plan", plan });
  assert.deepEqual(
    s.runs.map((r) => r.seats[0].offer.fare),
    [2000, 2500],
  );
  assert.deepEqual(
    s.runs.map((r) => r.seats.length),
    [4, 3],
  );
});
test("operator group policy overrides legacy student preferences", () => {
  const plan = defaultPlan();
  plan.sharedConsent = true;
  plan.minGroup = 4;
  plan.maxFare = 1900;
  const s = apply(seed(), { type: "plan", plan });
  assert.equal(s.runs.length, 2);
  assert.equal(s.unserved.length, 0);
});
test("privacy and timing independent and Flex explicit", () => {
  for (const mode of ["PRIVATE", "SHARED"] as const) {
    const plan = defaultPlan();
    plan.mode = mode;
    plan.timing = "FLEX";
    plan.sharedConsent = true;
    assert.throws(() => validatePlan(plan), /Explicitly/);
    plan.flexConsent = true;
    validatePlan(plan);
    const s = apply(seed(), { type: "plan", plan });
    assert.equal(s.runs[0].mode, mode);
    assert.equal(s.runs[0].timing, "FLEX");
  }
});
test("invalid empty overlap and impossible schedules reject", () => {
  const plan = defaultPlan();
  plan.sharedConsent = true;
  plan.days[0].deadline = "07:45";
  assert.throws(() => validatePlan(plan));
  plan.days[0].deadline = "08:30";
  plan.days[0].returnPickup = "08:00";
  assert.throws(() => validatePlan(plan));
  plan.days.forEach((d) => {
    d.outbound = false;
    d.back = false;
  });
  assert.throws(() => validatePlan(plan));
});
test("vehicle capacity and arrival remain hard constraints", () => {
  let s = ready();
  s.drivers.find((d) => d.id === s.runs[0].driverId)!.capacity = 2;
  assert.throws(
    () => apply(s, { type: "dispatch", runId: s.runs[0].id }),
    /capacity/,
  );
  s = ready();
  s.runs[0].seats[1].deadline = addMinutes(s.runs[0].ends, -1);
  assert.throws(
    () => apply(s, { type: "dispatch", runId: s.runs[0].id }),
    /deadline/,
  );
});
test("rotation selects B instead of recently exposed A", () => {
  const s = planned();
  assert.equal(s.runs[0].driverId, "b");
  assert.equal(s.runs[0].rotation.exception, false);
});
test("rotation off chooses closest captain", () => {
  let s = seed();
  s.policy.enabled = false;
  const plan = defaultPlan();
  plan.sharedConsent = true;
  s = apply(s, { type: "plan", plan });
  assert.equal(s.runs[0].driverId, "a");
});
test("rotation soft exception serves with only A available", () => {
  let s = seed();
  s.drivers[1].available = false;
  s.drivers[2].available = false;
  const plan = defaultPlan();
  plan.sharedConsent = true;
  s = apply(s, { type: "plan", plan });
  assert.equal(s.runs[0].driverId, "a");
  assert.equal(s.runs[0].rotation.exception, true);
});
test("none available yields unserved", () => {
  const s = seed();
  s.drivers.forEach((d) => (d.available = false));
  const plan = defaultPlan();
  plan.sharedConsent = true;
  assert.equal(apply(s, { type: "plan", plan }).runs.length, 0);
});
test("policy changes do not silently reassign existing runs", () => {
  const s = accepted();
  const next = apply(s, {
    type: "policy",
    policy: { ...s.policy, enabled: false },
  });
  assert.equal(next.runs[0].driverId, s.runs[0].driverId);
  assert.equal(next.runs[0].driverAccepted, s.runs[0].driverAccepted);
});
test("cancel another seat protects fares and requires rematch consent", () => {
  let s = accepted();
  const fare = s.runs[0].seats[0].offer.fare;
  s = apply(s, { type: "cancel", seatId: s.runs[0].seats[1].id });
  assert.equal(s.runs[0].status, "replacement");
  assert.equal(s.runs[0].seats[0].offer.fare, fare);
  assert.equal(wallet(s).held, 2000);
  s = apply(s, { type: "rematch", runId: s.runs[0].id });
  assert.equal(liveSeats(s.runs[0]).length, 4);
  assert.equal(s.runs[0].driverAccepted, undefined);
  assert.equal(s.runs[0].payout, 6800);
});
test("unavailable captain requires new acceptance and failed replacement releases all", () => {
  let s = accepted();
  for (const d of [...s.drivers])
    s = apply(s, { type: "availability", driverId: d.id, available: false });
  s = apply(s, { type: "rematch", runId: s.runs[0].id });
  assert.equal(s.runs[0].status, "unfulfilled");
  assert.equal(wallet(s).available, 50000);
  assert.equal(wallet(s, "b").held, 0);
});
test("failure scenario leaves refunds and payouts uncreated before completion", () => {
  let s = accepted();
  s = apply(s, { type: "fail", runId: s.runs[0].id });
  s = apply(s, { type: "fail", runId: s.runs[0].id });
  assert.equal(wallet(s).available, 50000);
  assert.equal(s.payouts.length, 0);
  assert.equal(s.ledger.filter((e) => e.type === "REFUND").length, 0);
});
test("comparison uses identical demand and reconciles every seat once", () => {
  const results = ["Traditional", "Campus Private", "Campus Hybrid"].map((s) =>
    compareScenario(s as any, seed().policy),
  );
  for (const r of results) {
    const ids = r.runs
      .flatMap((run) => run.seats.map((s) => s.id))
      .concat(r.unserved.map((s) => s.id));
    assert.equal(ids.length, 300);
    assert.equal(new Set(ids).size, 300);
    assert.equal(r.inputId, "campus-v3-demand-1");
    assert.ok(
      r.runs.every(
        (run) =>
          run.seats.length <= 4 &&
          run.seats.every((s) => run.end <= s.deadline),
      ),
    );
    assert.ok(
      r.runs
        .filter((run) => run.seats.length > 1)
        .every((run) => run.seats.every((s) => s.sharedConsent)),
    );
  }
});
test("comparison reproducible and no unavailable captain assigned", () => {
  const a = compareScenario("Campus Hybrid", seed().policy, [0]);
  assert.deepEqual(a, compareScenario("Campus Hybrid", seed().policy, [0]));
  assert.ok(a.runs.every((r) => r.driver !== 0));
});
test("financial lab original and Shared arithmetic", () => {
  const e = economics(4, 15, 2500, 350, 60);
  assert.deepEqual(e, {
    gross: 8000,
    fee: 1200,
    payout: 6800,
    driver: 4300,
    platform: 850,
    hourly: 4300,
  });
  assert.equal(4 * 550, 2200);
  assert.ok(economics(2, 15, 10000, 2000, 60).platform < 0);
  assert.throws(() => economics(1, 15, 2500, 350, 60));
});
test("fourth applicant atomically lowers fares and releases excess holds", () => {
  let s = seed();
  s = apply(s, { type: "topup", amount: 50000 });
  const plan = defaultPlan();
  plan.sharedConsent = true;
  plan.days[0].outbound = false;
  s = apply(s, { type: "plan", plan });
  s = apply(s, { type: "driverAccept", runId: s.runs[0].id });
  s = apply(s, { type: "accept", seatId: s.runs[0].seats[0].id });
  assert.equal(wallet(s).held, 2500);
  s = apply(s, { type: "addSeat", runId: s.runs[0].id });
  assert.equal(wallet(s).held, 2000);
  assert.equal(wallet(s).total, 50000);
  assert.equal(s.runs[0].seats[0].offer.fare, 2000);
  assert.equal(s.runs[0].driverAccepted, undefined);
  assert.equal(s.runs[0].payout, 6800);
  assert.throws(() => apply(s, { type: "addSeat", runId: s.runs[0].id }));
});
test("overlapping student offers return explicit unserved legs", () => {
  const s = planned();
  const plan = defaultPlan();
  plan.sharedConsent = true;
  plan.days[0].back = false;
  const next = apply(s, { type: "plan", plan });
  assert.equal(next.runs.length, 1);
  assert.match(next.unserved[0].reason, /overlaps/);
});
test("new offers require a reachable evening confirmation window", () => {
  let state = seed();
  state = apply(state, { type: "clock", now: "2026-11-29T06:00:00+03:00" });
  const plan = defaultPlan();
  plan.sharedConsent = true;
  const next = apply(state, { type: "plan", plan });
  assert.equal(next.runs.length, 0);
  assert.equal(next.unserved.length, 2);
  assert.match(next.unserved[0].reason, /confirmation window/);
});

test("planner validates the current step before later consents", () => {
  const plan = defaultPlan();
  assert.doesNotThrow(() => validatePlanStep(plan, 0));
  assert.doesNotThrow(() => validatePlanStep(plan, 1));
  assert.throws(() => validatePlanStep(plan, 2), /shared route/);
  plan.days[0].deadline = "07:42";
  assert.throws(() => validatePlanStep(plan, 1), /enough time/);
  plan.days = plan.days.map((d) => ({ ...d, outbound: false, back: false }));
  assert.throws(() => validatePlanStep(plan, 1), /at least one/);
});
test("confirmation window gates include the boundary and reject early and late responses", () => {
  const s = accepted();
  const run = s.runs[0];
  for (const kind of ["evening", "final"] as const) {
    const open = checkpoint(run, kind);
    assert.equal(
      confirmationWindow(run, kind, addMinutes(open, -1)).available,
      false,
    );
    assert.equal(confirmationWindow(run, kind, open).available, true);
    const close = confirmationWindow(run, kind, open).closes;
    assert.equal(confirmationWindow(run, kind, close).available, true);
    assert.equal(
      confirmationWindow(run, kind, addMinutes(close, 1)).available,
      false,
    );
  }
});
test("separate top-up intents add the same amount independently", () => {
  let s = transition(seed(), { type: "topup", amount: 10000 }, "first-topup");
  s = transition(s, { type: "topup", amount: 10000 }, "second-topup");
  assert.equal(wallet(s).available, 20000);
  assert.equal(s.ledger.length, 2);
});
test("an empty cancelled private run cannot rematch", () => {
  let s = accepted("PRIVATE");
  const run = s.runs[0];
  s = apply(s, { type: "cancel", seatId: run.seats[0].id });
  assert.equal(s.runs[0].status, "unfulfilled");
  assert.equal(wallet(s).held, 0);
  assert.throws(() => apply(s, { type: "rematch", runId: run.id }), /closed/);
});
test("replacing a cancelled replacement uses its still-existing stop", () => {
  let s = accepted();
  const run = s.runs[0];
  s = apply(s, { type: "cancel", seatId: run.seats[1].id });
  s = apply(s, { type: "rematch", runId: run.id });
  const replacement = s.runs[0].seats.find((seat) => seat.studentId === "e")!;
  s = apply(s, { type: "cancel", seatId: replacement.id });
  s = apply(s, { type: "rematch", runId: run.id });
  const current = s.runs[0];
  assert.equal(liveSeats(current).length, 4);
  const pickupIds = current.stops
    .filter((stop) => stop.kind === "pickup")
    .map((stop) => stop.seatId);
  assert.equal(new Set(pickupIds).size, 4);
  for (const seat of liveSeats(current)) assert.ok(pickupIds.includes(seat.id));
  assert.equal(wallet(s).held, 2000);
});
test("one replacement applicant cannot occupy two seats", () => {
  let s = accepted();
  const run = s.runs[0];
  s = apply(s, { type: "cancel", seatId: run.seats[1].id });
  s = apply(s, { type: "rematch", runId: run.id });
  s = apply(s, { type: "cancel", seatId: run.seats[2].id });
  assert.throws(
    () => apply(s, { type: "rematch", runId: run.id }),
    /additional compatible/,
  );
  assert.equal(liveSeats(s.runs[0]).length, 3);
});
test("boarding requires captain arrival before passenger pickup", () => {
  let s = ready("PRIVATE");
  s.runs[0].arrivedAt = undefined;
  assert.throws(
    () => apply(s, { type: "dispatch", runId: s.runs[0].id }),
    /arrival/,
  );
  s = apply(s, { type: "arrive", runId: s.runs[0].id });
  assert.equal(
    apply(s, { type: "dispatch", runId: s.runs[0].id }).runs[0].status,
    "dispatched",
  );
});

test("calendar month materializes actual weekdays including year and leap boundaries", () => {
  const p = defaultPlan();
  p.period = "MONTH";
  p.startDate = "2028-02-01";
  p.days.forEach((d) => {
    d.outbound = true;
    d.back = true;
  });
  const dates = planDates(p);
  assert.equal(dates.length, 21);
  assert.equal(dates.at(-1)?.date, "2028-02-29");
  p.startDate = "2026-12-01";
  assert.equal(planDates(p).length, 23);
  p.startDate = "2027-02-29";
  assert.throws(() => planDates(p));
});
test("monthly bookings have unique dates and no weekday collisions", () => {
  const p = defaultPlan();
  p.period = "MONTH";
  p.startDate = "2026-12-01";
  p.sharedConsent = true;
  const s = apply(seed(), { type: "plan", plan: p });
  assert.equal(s.runs.length, 8);
  assert.equal(new Set(s.runs.map((r) => r.starts)).size, 8);
});
test("locations must be finite and inside service bounds", () => {
  validatePlace({ label: "Home", lat: 32.01, lng: 35.86 });
  for (const place of [
    undefined,
    { label: "Home", lat: NaN, lng: 35.8 },
    { label: "Home", lat: 50, lng: 35.8 },
    { label: "", lat: 32, lng: 35.8 },
  ])
    assert.throws(() => validatePlace(place));
});
test("Private lifecycle never enters the Shared ledger", () => {
  let s = accepted("PRIVATE", 0);
  assert.equal(s.ledger.length, 0);
  assert.equal(s.payments[0].status, "reserved");
  s = apply(s, { type: "cancel", seatId: s.runs[0].seats[0].id });
  assert.equal(s.payments[0].status, "cancelled");
  assert.equal(s.ledger.length, 0);
  s = completed("PRIVATE");
  s = apply(s, { type: "payPrivate", runId: s.runs[0].id });
  s = apply(s, { type: "payPrivate", runId: s.runs[0].id });
  assert.equal(s.payouts.length, 1);
  s = apply(s, { type: "refund", seatId: s.runs[0].seats[0].id });
  assert.equal(s.payments[0].status, "refunded");
  assert.equal(wallet(s).total, 50000);
});
test("server time expires missed night confirmation and releases every held fare once", () => {
  let s = accepted();
  s = advanceTime(
    s,
    addMinutes(confirmationWindow(s.runs[0], "evening", s.now).closes, 1),
  );
  assert.equal(s.runs[0].status, "unfulfilled");
  assert.equal(wallet(s).held, 0);
  const count = s.ledger.length;
  s = advanceTime(s, addMinutes(s.now, 1));
  assert.equal(s.ledger.length, count);
});
test("second confirmation opens exactly 15 minutes before pickup", () => {
  let s = accepted();
  s = apply(s, { type: "clock", now: checkpoint(s.runs[0], "evening") });
  for (const seat of s.runs[0].seats)
    s = apply(s, { type: "evening", seatId: seat.id });
  assert.equal(
    Date.parse(s.runs[0].starts) - Date.parse(checkpoint(s.runs[0], "final")),
    15 * 60000,
  );
  s = advanceTime(s, addMinutes(s.runs[0].starts, -16));
  assert.throws(
    () => apply(s, { type: "final", seatId: s.runs[0].seats[0].id }),
    /window/,
  );
  s = advanceTime(s, addMinutes(s.runs[0].starts, -15));
  s = apply(s, { type: "final", seatId: s.runs[0].seats[0].id });
  assert.ok(s.runs[0].seats[0].final);
  s = advanceTime(s, addMinutes(s.runs[0].starts, -4));
  assert.equal(s.runs[0].status, "unfulfilled");
  assert.equal(wallet(s).held, 0);
});
test("reassignment clears a previous captain arrival", () => {
  let s = ready("PRIVATE");
  const run = s.runs[0];
  s = apply(s, { type: "decline", runId: run.id });
  s = apply(s, { type: "rematch", runId: run.id });
  assert.equal(s.runs[0].arrivedAt, undefined);
});
test("late passenger replacement cannot bypass the night-before check", () => {
  let s = accepted();
  s = apply(s, { type: "clock", now: checkpoint(s.runs[0], "evening") });
  for (const seat of s.runs[0].seats)
    s = apply(s, { type: "evening", seatId: seat.id });
  s = apply(s, { type: "clock", now: addMinutes(s.runs[0].starts, -60) });
  s = apply(s, { type: "cancel", seatId: s.runs[0].seats[1].id });
  s = apply(s, { type: "rematch", runId: s.runs[0].id });
  assert.equal(s.runs[0].status, "unfulfilled");
  assert.equal(wallet(s).held, 0);
});
