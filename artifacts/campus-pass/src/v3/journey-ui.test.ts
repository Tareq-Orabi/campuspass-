import test from "node:test";
import assert from "node:assert/strict";
import {
  defaultPlan,
  seed,
  transition,
  confirmationWindow,
  type DemoState,
} from "./domain";
import {
  pickupStop,
  actionNeeded,
  rideStage,
  studentJourneys,
  upcomingJourneys,
  visibleStops,
} from "./journey-ui";
function fixture(): DemoState {
  const plan = defaultPlan();
  plan.sharedConsent = true;
  return transition(seed(), { type: "plan", plan }, "journey-ui-fixture");
}
test("student journey views exclude other students and cancelled seats", () => {
  const state = fixture();
  const other = structuredClone(state.runs[0]);
  other.id = "other-student";
  other.seats.forEach((seat) => {
    seat.mine = false;
  });
  state.runs.push(other);
  assert.ok(!studentJourneys(state).includes(other));
  const cancelled = state.runs[0];
  cancelled.seats
    .filter((seat) => seat.mine)
    .forEach((seat) => {
      seat.status = "cancelled";
    });
  assert.ok(studentJourneys(state).includes(cancelled));
  assert.ok(!upcomingJourneys(state).includes(cancelled));
});
test("an active boarding journey takes priority over an earlier offer", () => {
  const state = fixture();
  assert.ok(state.runs.length > 1);
  const active = state.runs.at(-1)!;
  active.status = "dispatched";
  active.seats.find((seat) => seat.mine)!.status = "dispatched";
  assert.equal(upcomingJourneys(state)[0].id, active.id);
});
test("attendance attention follows the actual open window and same-day return policy", () => {
  const run = fixture().runs[0];
  const seat = run.seats.find((item) => item.mine)!;
  seat.status = "reserved";
  run.confirmationPolicy = "departure";
  const window = confirmationWindow(run, "final", run.starts);
  assert.equal(
    actionNeeded(run, new Date(Date.parse(window.opens) - 1000).toISOString()),
    false,
  );
  assert.equal(actionNeeded(run, window.opens), true);
  seat.final = window.opens;
  assert.equal(actionNeeded(run, window.opens), false);
});
test("cancelled passengers never see another passenger’s boarding progress", () => {
  const run = fixture().runs[0];
  run.status = "dispatched";
  const seat = run.seats.find((item) => item.mine)!;
  seat.status = "cancelled";
  assert.equal(rideStage(run, seat).step, -1);
  assert.equal(rideStage(run, seat).title, "Booking cancelled");
  assert.ok(visibleStops(run).every((stop) => stop.seatId !== seat.id));
});
test("expired offers do not appear as actionable", () => {
  const run = fixture().runs[0];
  const seat = run.seats.find((item) => item.mine)!;
  assert.equal(
    actionNeeded(
      run,
      new Date(Date.parse(seat.offer.expires) + 1).toISOString(),
    ),
    false,
  );
});

test("captain navigation targets pickup rather than an unassigned destination stop", () => {
  const run = fixture().runs[0];
  assert.equal(pickupStop(run)?.kind, "pickup");
  const seat = run.seats.find((item) => item.mine)!;
  assert.equal(pickupStop(run, seat)?.seatId, seat.id);
});
