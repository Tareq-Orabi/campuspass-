export type RideMode = "PRIVATE" | "SHARED";
export type Timing = "STANDARD" | "FLEX";
export type SeatStatus =
  | "offered"
  | "reserved"
  | "dispatched"
  | "completed"
  | "cancelled"
  | "unfulfilled";
export type RunStatus =
  | "offered"
  | "accepted"
  | "replacement"
  | "dispatched"
  | "completed"
  | "unfulfilled";
export type LedgerType = "TOP_UP" | "HOLD" | "CAPTURE" | "RELEASE" | "REFUND";
export interface DayPlan {
  day: number;
  outbound: boolean;
  back: boolean;
  pickup: string;
  deadline: string;
  returnPickup: string;
  returnDeadline: string;
}
export interface Place {
  label: string;
  lat: number;
  lng: number;
}
export interface WeeklyPlan {
  period?: "WEEK" | "MONTH";
  startDate?: string;
  pickupLocation?: Place;
  returnLocation?: Place;
  id: string;
  area: string;
  meeting: string;
  returnArea: string;
  mode: RideMode;
  timing: Timing;
  flex: number;
  flexConsent: boolean;
  sharedConsent: boolean;
  minGroup: number;
  maxFare: number;
  days: DayPlan[];
}
export interface Student {
  id: string;
  name: string;
}
export interface Driver {
  id: string;
  name: string;
  available: boolean;
  eligible: boolean;
  capacity: number;
  pickupMinutes: number;
  pickupCost: number;
  plate: string;
}
export interface Stop {
  location?: Place;
  id: string;
  label: string;
  at: string;
  seatId?: string;
  kind: "pickup" | "dropoff";
}
export interface Offer {
  id: string;
  revision: number;
  fare: number;
  expires: string;
  acceptedAt?: string;
}
export interface SeatBooking {
  id: string;
  studentId: string;
  runId: string;
  mine: boolean;
  status: SeatStatus;
  pickup: string;
  windowEnd: string;
  deadline: string;
  offer: Offer;
  evening?: string;
  final?: string;
  refunded?: boolean;
}
export const usesBalance = (run: VehicleRun) =>
  run.mode === "SHARED" || run.paymentMethod === "COINS";
export const coinPrice = (amount: number) =>
  `${(amount / 1000).toFixed(2)} coins`;
export interface VehicleRun {
  confirmationPolicy?: "departure";
  paymentMethod?: "COINS";
  id: string;
  planId: string;
  day: number;
  direction: "Outbound" | "Return";
  mode: RideMode;
  timing: Timing;
  status: RunStatus;
  driverId: string;
  payout: number;
  driverAccepted?: string;
  arrivedAt?: string;
  seats: SeatBooking[];
  stops: Stop[];
  starts: string;
  ends: string;
  distance: number;
  operatingCost: number;
  platformCost: number;
  declined: string[];
  notices: string[];
  rotation: RotationDecision;
  originalOccupancy: number;
  pickedUp: string[];
}
export interface RotationPolicy {
  enabled: boolean;
  cooldownDays: number;
  maxMinutes: number;
  maxCost: number;
}
export interface PairHistory {
  studentId: string;
  driverId: string;
  completedAt: string;
  runId: string;
}
export interface RotationDecision {
  selected: string;
  reason: string;
  exception: boolean;
  repeats: number;
  deltaMinutes: number;
  deltaCost: number;
  candidates: string[];
}
export interface LedgerEntry {
  id: string;
  key: string;
  studentId: string;
  seatId?: string;
  runId?: string;
  quoteId?: string;
  mode?: RideMode;
  type: LedgerType;
  amount: number;
  at: string;
  note: string;
}
export interface Unserved {
  serviceDate?: string;
  id: string;
  day: number;
  direction: string;
  reason: string;
}
export interface DemoState {
  live?: boolean;
  currentUser?: {
    id: string;
    name: string;
    email: string;
    role: string;
    verified: boolean;
    approved: boolean;
  };
  bookingRequests?: BookingRequest[];
  version: 3;
  revision: number;
  sequence: number;
  now: string;
  clockMode?: "real" | "test";
  payments: {
    seatId: string;
    runId: string;
    amount: number;
    status: "reserved" | "due" | "paid" | "cancelled" | "refunded";
    paidAt?: string;
  }[];
  students: Student[];
  drivers: Driver[];
  plans: WeeklyPlan[];
  runs: VehicleRun[];
  unserved: Unserved[];
  ledger: LedgerEntry[];
  payouts: { runId: string; driverId: string; amount: number }[];
  history: PairHistory[];
  policy: RotationPolicy;
  receipts: Record<string, string>;
  audit: { at: string; text: string }[];
}
export interface BookingRequest {
  id: string;
  studentId: string;
  planId: string;
  day: number;
  direction: string;
  mode: RideMode;
  timing: Timing;
  pickup: string;
  cutoff: string;
  deadline: string | null;
  from: Place;
  to: Place;
  status: string;
  runId?: string;
  revision?: number;
  searchAt?: string;
  autoReturn?: boolean;
  options?: ReturnOption[];
}
export interface ReturnOption {
  id: string;
  mode: RideMode;
  pickup: string;
  arrival: string;
  fare: number;
  driverName: string;
  seatsAvailable: number;
  waitMinutes: number;
  distanceKm: number;
}
export type Command =
  | { type: "topup"; amount: number }
  | { type: "plan"; plan: WeeklyPlan; sparse?: boolean }
  | { type: "accept"; seatId: string }
  | {
      type:
        | "arrive"
        | "payPrivate"
        | "driverAccept"
        | "decline"
        | "dispatch"
        | "complete"
        | "rematch"
        | "fail"
        | "addSeat";
      runId: string;
    }
  | { type: "pickup"; runId: string; seatId: string }
  | { type: "evening" | "final" | "cancel" | "refund"; seatId: string }
  | { type: "clock"; now: string }
  | { type: "availability"; driverId: string; available: boolean }
  | { type: "policy"; policy: RotationPolicy };
export const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday"];
export const money = (fils: number) =>
  `${(fils / 1000).toLocaleString("en-JO", { minimumFractionDigits: 2, maximumFractionDigits: 3 })} JOD`;
export const time = (value: string) =>
  new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Amman",
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date(value));
export const date = (value: string) =>
  new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Amman",
    weekday: "short",
    day: "numeric",
    month: "short",
  }).format(new Date(value));
export const addMinutes = (value: string, minutes: number) =>
  new Date(Date.parse(value) + minutes * 60000).toISOString();
export const terminal = (seat: SeatBooking) =>
  ["cancelled", "unfulfilled", "completed"].includes(seat.status);
export const liveSeats = (run: VehicleRun) =>
  run.seats.filter((s) => !["cancelled", "unfulfilled"].includes(s.status));
export const tierFare = (seats: number) =>
  ({ 1: 4000, 2: 3000, 3: 2500, 4: 2000 })[seats] ?? 0;
export function parseMoney(value: string) {
  if (!/^\d+(\.\d{1,3})?$/.test(value))
    throw new Error("Enter a positive JOD amount with up to three decimals.");
  const [whole, fraction = ""] = value.split(".");
  const amount = Number(whole) * 1000 + Number(fraction.padEnd(3, "0"));
  if (!Number.isSafeInteger(amount) || amount <= 0 || amount > 1000000)
    throw new Error("Use an amount between 0.001 and 1,000 JOD.");
  return amount;
}
export function wallet(
  state: DemoState,
  studentId = state.currentUser?.id || "lina",
) {
  const entries = state.ledger.filter((e) => e.studentId === studentId);
  const total = entries.reduce(
    (n, e) =>
      n +
      (e.type === "TOP_UP" || e.type === "REFUND"
        ? e.amount
        : e.type === "CAPTURE"
          ? -e.amount
          : 0),
    0,
  );
  const held = entries.reduce(
    (n, e) =>
      n +
      (e.type === "HOLD"
        ? e.amount
        : e.type === "RELEASE" || e.type === "CAPTURE"
          ? -e.amount
          : 0),
    0,
  );
  return { total, held, available: total - held };
}
export function localDay(iso: string) {
  return new Date(Date.parse(iso) + 10800000).toISOString().slice(0, 10);
}
export function nextStart(now: string) {
  const d = new Date(`${localDay(now)}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + ((7 - d.getUTCDay()) % 7));
  if (d.toISOString().slice(0, 10) <= localDay(now))
    d.setUTCDate(d.getUTCDate() + 7);
  return d.toISOString().slice(0, 10);
}
export function planDates(plan: WeeklyPlan) {
  const start = plan.startDate || "2026-11-29";
  requireRule(
    /^\d{4}-\d{2}-\d{2}$/.test(start) &&
      Number.isFinite(Date.parse(`${start}T00:00:00Z`)) &&
      new Date(`${start}T00:00:00Z`).toISOString().slice(0, 10) === start,
    "Choose a valid start date.",
  );
  requireRule(
    !plan.period || ["WEEK", "MONTH"].includes(plan.period),
    "Choose a week or month.",
  );
  const d = new Date(`${start}T00:00:00Z`);
  if (plan.period === "MONTH")
    requireRule(
      d.getUTCDate() === 1,
      "Monthly plans start on the first of the month.",
    );
  const end = new Date(d);
  if (plan.period === "MONTH") end.setUTCMonth(end.getUTCMonth() + 1);
  else end.setUTCDate(end.getUTCDate() + 7);
  const result: { date: string; schedule: DayPlan }[] = [];
  while (d < end) {
    const schedule = plan.days.find((x) => x.day === d.getUTCDay());
    if (schedule && (schedule.outbound || schedule.back))
      result.push({ date: d.toISOString().slice(0, 10), schedule });
    d.setUTCDate(d.getUTCDate() + 1);
  }
  return result;
}
export function validatePlace(place: Place | undefined) {
  requireRule(
    place &&
      typeof place.label === "string" &&
      place.label.trim().length >= 2 &&
      place.label.length <= 180 &&
      Number.isFinite(place.lat) &&
      Number.isFinite(place.lng) &&
      place.lat >= 31.7 &&
      place.lat <= 32.25 &&
      place.lng >= 35.6 &&
      place.lng <= 36.15,
    "Set a pickup and return pin within the Amman service area.",
  );
}
export function defaultPlan(): WeeklyPlan {
  return {
    id: "",
    period: "WEEK",
    startDate: "2026-11-29",
    area: "Khalda",
    meeting: "Library meeting point",
    returnArea: "Khalda",
    mode: "SHARED",
    timing: "STANDARD",
    flex: 15,
    flexConsent: false,
    sharedConsent: false,
    minGroup: 2,
    maxFare: 3000,
    days: DAYS.map((_, day) => ({
      day,
      outbound: day === 0,
      back: day === 0,
      pickup: "07:40",
      deadline: "08:30",
      returnPickup: "15:00",
      returnDeadline: "16:00",
    })),
  };
}
export function validatePlan(plan: WeeklyPlan, outboundMinutes?: number) {
  planDates(plan);
  if (plan.pickupLocation || plan.returnLocation) {
    validatePlace(plan.pickupLocation);
    validatePlace(plan.returnLocation);
  }
  requireRule(
    ["PRIVATE", "SHARED"].includes(plan.mode) &&
      ["STANDARD", "FLEX"].includes(plan.timing),
    "Choose a valid ride and timing.",
  );
  if (!plan.area.trim() || !plan.meeting.trim() || !plan.returnArea.trim())
    throw new Error("Choose your area, meeting point and return destination.");
  if (!plan.days.some((d) => d.outbound || d.back))
    throw new Error("Select at least one journey.");
  if (plan.mode === "SHARED" && !plan.sharedConsent)
    throw new Error("Accept the proposed shared route to continue.");
  if (plan.timing === "FLEX" && !plan.flexConsent)
    throw new Error("Explicitly accept your pickup window.");
  if (
    !Number.isInteger(plan.flex) ||
    plan.flex < 10 ||
    plan.flex > 20 ||
    ![2, 3, 4].includes(plan.minGroup)
  )
    throw new Error("Invalid group size or flexibility.");
  if (!Number.isInteger(plan.maxFare) || plan.maxFare <= 0)
    throw new Error("Maximum fare must be positive integer fils.");
  if (new Set(plan.days.map((d) => d.day)).size !== plan.days.length)
    throw new Error("Duplicate service day.");
  for (const d of plan.days) {
    if (!Number.isInteger(d.day) || d.day < 0 || d.day > 4)
      throw new Error("Choose Sunday through Thursday.");
    const minute = (v: string) => {
      if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(v))
        throw new Error("Enter a valid time.");
      return Number(v.slice(0, 2)) * 60 + Number(v.slice(3));
    };
    const defaultTravelMinutes = plan.mode === "SHARED" ? 35 : 30;
    for (const [enabled, pickup, deadline, travelMinutes] of [
      [d.outbound, d.pickup, d.deadline, outboundMinutes ?? defaultTravelMinutes],
      [d.back, d.returnPickup, d.returnDeadline, defaultTravelMinutes],
    ] as const) {
      if (
        enabled &&
        minute(deadline) <
          minute(pickup) +
            travelMinutes +
            (plan.timing === "FLEX" ? plan.flex : 0)
      )
        throw new Error(
          `${DAYS[d.day]} needs enough time for travel and the full pickup window.`,
        );
    }
    if (d.outbound && d.back && minute(d.returnPickup) <= minute(d.deadline))
      throw new Error(`${DAYS[d.day]} return overlaps the outbound journey.`);
  }
}
export function seed(): DemoState {
  return {
    version: 3,
    revision: 0,
    sequence: 0,
    now: "2026-11-28T17:00:00+03:00",
    payments: [],
    students: ["Lina", "Seat B", "Seat C", "Seat D", "Replacement seat"].map(
      (name, i) => ({ id: ["lina", "b", "c", "d", "e"][i], name }),
    ),
    drivers: [
      { id: "a", name: "Ahmad", pickupMinutes: 8, pickupCost: 200 },
      { id: "b", name: "Omar", pickupMinutes: 10, pickupCost: 240 },
      { id: "c", name: "Nour", pickupMinutes: 12, pickupCost: 280 },
    ].map((d) => ({
      ...d,
      available: true,
      eligible: true,
      capacity: 4,
      plate: `DEMO ${d.id.toUpperCase()}`,
    })),
    plans: [],
    runs: [],
    unserved: [],
    ledger: [],
    payouts: [],
    history: ["lina", "b", "c", "d"].map((studentId) => ({
      studentId,
      driverId: "a",
      completedAt: "2026-11-26T08:20:00+03:00",
      runId: "synthetic-history",
    })),
    policy: { enabled: true, cooldownDays: 10, maxMinutes: 5, maxCost: 150 },
    receipts: {},
    audit: [],
  };
}
function requireRule(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}
function id(state: DemoState, prefix: string) {
  return `${prefix}-${++state.sequence}`;
}
function ledger(
  state: DemoState,
  studentId: string,
  type: LedgerType,
  amount: number,
  key: string,
  seat?: SeatBooking,
  run?: VehicleRun,
) {
  if (state.ledger.some((e) => e.key === key)) return;
  state.ledger.push({
    id: id(state, "tx"),
    key,
    studentId,
    type,
    amount,
    at: state.now,
    seatId: seat?.id,
    runId: run?.id,
    quoteId: seat?.offer.id,
    mode: run?.mode,
    note: {
      TOP_UP: "Simulated funded credit",
      HOLD: "Reserved for accepted seat",
      CAPTURE: "Completed seat",
      RELEASE: "Reserved credit returned to available",
      REFUND: "Service adjustment linked to capture",
    }[type],
  });
}
function seatHeld(state: DemoState, seat: SeatBooking) {
  return state.ledger
    .filter((e) => e.seatId === seat.id)
    .reduce(
      (n, e) =>
        n +
        (e.type === "HOLD"
          ? e.amount
          : e.type === "RELEASE" || e.type === "CAPTURE"
            ? -e.amount
            : 0),
      0,
    );
}
function release(state: DemoState, seat: SeatBooking, run: VehicleRun) {
  const payment = state.payments.find((p) => p.seatId === seat.id);
  if (payment && payment.status === "reserved") payment.status = "cancelled";
  const held = seatHeld(state, seat);
  if (held > 0)
    ledger(
      state,
      seat.studentId,
      "RELEASE",
      held,
      `${seat.id}:release:${seat.offer.revision}`,
      seat,
      run,
    );
}
function dayNumber(iso: string) {
  return Math.floor((Date.parse(iso) + 10800000) / 86400000);
}
export function selectDriver(
  state: DemoState,
  students: string[],
  starts: string,
  ends: string,
  excluded: string[] = [],
): RotationDecision {
  const candidates = state.drivers
    .filter(
      (d) =>
        d.available &&
        d.eligible &&
        d.capacity >= students.length &&
        !excluded.includes(d.id) &&
        !state.runs.some(
          (r) =>
            r.driverId === d.id &&
            !["unfulfilled", "completed"].includes(r.status) &&
            Date.parse(starts) < Date.parse(r.ends) + 15 * 60000 &&
            Date.parse(ends) + 15 * 60000 > Date.parse(r.starts),
        ),
    )
    .sort((a, b) => a.pickupMinutes - b.pickupMinutes);
  const first = candidates[0];
  if (!first)
    return {
      selected: "",
      reason: "No available driver satisfies capacity and travel buffers.",
      exception: false,
      repeats: 0,
      deltaMinutes: 0,
      deltaCost: 0,
      candidates: [],
    };
  const repeats = (driverId: string) =>
    students.filter(
      (studentId) =>
        state.history.some(
          (h) =>
            h.studentId === studentId &&
            h.driverId === driverId &&
            dayNumber(starts) - dayNumber(h.completedAt) >= 0 &&
            dayNumber(starts) - dayNumber(h.completedAt) <
              state.policy.cooldownDays,
        ) ||
        state.runs.some(
          (r) =>
            r.driverId === driverId &&
            !["unfulfilled"].includes(r.status) &&
            Math.abs(dayNumber(starts) - dayNumber(r.starts)) <
              state.policy.cooldownDays &&
            liveSeats(r).some((s) => s.studentId === studentId),
        ),
    ).length;
  const alternatives = candidates.filter(
    (d) =>
      d.pickupMinutes - first.pickupMinutes <= state.policy.maxMinutes &&
      d.pickupCost - first.pickupCost <= state.policy.maxCost,
  );
  const selected = state.policy.enabled
    ? [...alternatives].sort(
        (a, b) =>
          repeats(a.id) - repeats(b.id) || a.pickupMinutes - b.pickupMinutes,
      )[0]
    : first;
  const exception = state.policy.enabled && repeats(selected.id) > 0;
  return {
    selected: selected.id,
    reason: exception
      ? "Recent pair exposure retained because every feasible alternative repeats a pair or exceeds guardrails."
      : state.policy.enabled
        ? "Selected eligible captain with least recent or planned pair exposure within cost/time guardrails."
        : "Nearest eligible captain selected with rotation off.",
    exception,
    repeats: repeats(selected.id),
    deltaMinutes: selected.pickupMinutes - first.pickupMinutes,
    deltaCost: selected.pickupCost - first.pickupCost,
    candidates: candidates.map((d) => d.id),
  };
}
function createPlan(state: DemoState, plan: WeeklyPlan, sparse = false) {
  validatePlan(plan);
  plan.id = id(state, "plan");
  state.plans.push(plan);
  for (const { date: day, schedule: d } of planDates(plan))
    for (const direction of ["Outbound", "Return"] as const) {
      if (!(direction === "Outbound" ? d.outbound : d.back)) continue;
      const pickup = `${day}T${direction === "Outbound" ? d.pickup : d.returnPickup}:00+03:00`;
      const deadline = `${day}T${direction === "Outbound" ? d.deadline : d.returnDeadline}:00+03:00`;
      const count =
        plan.mode === "PRIVATE"
          ? 1
          : sparse
            ? 1
            : direction === "Outbound"
              ? 4
              : 3;
      const fail = (reason: string) =>
        state.unserved.push({
          id: id(state, "unserved"),
          serviceDate: day,
          day: d.day,
          direction,
          reason,
        });
      if (Date.parse(pickup) <= Date.parse(state.now)) {
        fail("Pickup is in the past. Choose a future service date.");
        continue;
      }
      const priorEvening = new Date(Date.parse(pickup) + 10800000);
      priorEvening.setUTCDate(priorEvening.getUTCDate() - 1);
      const eveningCloses = Date.parse(
        `${priorEvening.toISOString().slice(0, 10)}T22:00:00+03:00`,
      );
      if (Date.parse(state.now) > eveningCloses) {
        fail(
          "The prior-evening confirmation window has closed. Choose a later service day.",
        );
        continue;
      }
      if (plan.mode === "SHARED" && count < 2) {
        fail(
          "Insufficient compatible applicants. Waiting for a group. You can explicitly request a Private plan.",
        );
        continue;
      }
      const fare = tierFare(count);
      const ends = addMinutes(pickup, plan.mode === "SHARED" ? 35 : 30);
      if (
        state.runs.some(
          (r) =>
            r.seats.some((s) => s.mine && !terminal(s)) &&
            Date.parse(pickup) < Date.parse(r.ends) &&
            Date.parse(ends) > Date.parse(r.starts),
        )
      ) {
        fail(
          "This journey overlaps an existing student offer or booking. Cancel it before requesting a replacement plan.",
        );
        continue;
      }
      const students = ["lina", "b", "c", "d"].slice(0, count);
      const rotation = selectDriver(
        state,
        students,
        addMinutes(pickup, -15),
        ends,
      );
      if (!rotation.selected) {
        fail(rotation.reason);
        continue;
      }
      const runId = id(state, "run");
      const run: VehicleRun = {
        id: runId,
        planId: plan.id,
        day: d.day,
        direction,
        mode: plan.mode,
        timing: plan.timing,
        status: "offered",
        driverId: rotation.selected,
        payout: Math.round(count * fare * (count === 1 ? 0.9 : 0.85)),
        seats: [],
        stops: [],
        starts: pickup,
        ends,
        distance: plan.mode === "SHARED" ? 21 : 18,
        operatingCost: count === 1 ? 1400 : 2500,
        platformCost: count === 1 ? 170 : 350,
        declined: [],
        notices: [
          "Synthetic compatible applicants have individually consented to these exact offers. Driver consent is pending.",
        ],
        rotation,
        originalOccupancy: count,
        pickedUp: [],
      };
      run.seats = students.map((studentId, i) => {
        const seatId = id(state, "seat");
        const at = addMinutes(pickup, i * 3);
        const seat: SeatBooking = {
          id: seatId,
          studentId,
          runId,
          mine: i === 0,
          status: i === 0 ? "offered" : "reserved",
          pickup: at,
          windowEnd: addMinutes(at, plan.timing === "FLEX" ? plan.flex : 0),
          deadline,
          offer: {
            id: id(state, "quote"),
            revision: 1,
            fare,
            expires: new Date(eveningCloses).toISOString(),
            acceptedAt: i === 0 ? undefined : state.now,
          },
        };
        if (i > 0) {
          ledger(state, studentId, "TOP_UP", fare, `${seatId}:fixture-funding`);
          ledger(state, studentId, "HOLD", fare, `${seatId}:hold`, seat, run);
        }
        return seat;
      });
      run.stops = run.seats.map((s, i) => ({
        id: id(state, "stop"),
        label:
          i === 0
            ? direction === "Outbound"
              ? `${plan.area} · ${plan.meeting}`
              : "AAU meeting point"
            : `Synthetic meeting point ${i + 1}`,
        at: s.pickup,
        seatId: s.id,
        kind: "pickup" as const,
        location:
          i === 0
            ? direction === "Outbound"
              ? plan.pickupLocation
              : {
                  label: "Al-Ahliyya Amman University",
                  lat: 32.04695,
                  lng: 35.7786,
                }
            : undefined,
      }));
      run.stops.push({
        id: id(state, "stop"),
        label:
          direction === "Outbound"
            ? "Al-Ahliyya Amman University"
            : `${plan.returnArea} meeting point`,
        at: ends,
        kind: "dropoff",
        location:
          direction === "Outbound"
            ? {
                label: "Al-Ahliyya Amman University",
                lat: 32.04695,
                lng: 35.7786,
              }
            : plan.returnLocation,
      });
      state.runs.push(run);
    }
}
function unfulfill(state: DemoState, run: VehicleRun, message: string) {
  for (const seat of liveSeats(run))
    if (seat.status !== "completed") {
      release(state, seat, run);
      seat.status = "unfulfilled";
    }
  run.status = "unfulfilled";
  run.notices.push(message);
}
function rematch(state: DemoState, run: VehicleRun) {
  requireRule(
    !["dispatched", "completed", "unfulfilled"].includes(run.status),
    "This route is already closed to replanning.",
  );
  if (Date.parse(state.now) > Date.parse(addMinutes(run.starts, -15))) {
    unfulfill(
      state,
      run,
      "Replacement cutoff passed. Unfulfilled holds released.",
    );
    return;
  }
  const active = liveSeats(run);
  if (run.mode === "SHARED" && active.length < run.originalOccupancy) {
    if (
      Date.parse(state.now) >
      Date.parse(confirmationWindow(run, "evening", state.now).closes)
    ) {
      unfulfill(
        state,
        run,
        "No replacement passenger completed the night-before check. Reservations released; no charge.",
      );
      return;
    }
    requireRule(
      !active.some((s) => s.studentId === "e"),
      "No additional compatible replacement applicant is available.",
    );
    const removed = run.seats.find(
      (s) =>
        s.status === "cancelled" &&
        run.stops.some((stop) => stop.seatId === s.id),
    );
    requireRule(removed, "No compatible replacement seat available.");
    const replacement: SeatBooking = {
      ...removed,
      id: id(state, "seat"),
      studentId: "e",
      mine: false,
      status: "reserved",
      evening: undefined,
      final: undefined,
      refunded: undefined,
      offer: {
        ...removed.offer,
        id: id(state, "quote"),
        acceptedAt: state.now,
      },
    };
    run.seats.push(replacement);
    run.stops = run.stops.filter((s) => !s.seatId || s.seatId !== removed.id);
    run.stops.splice(run.stops.length - 1, 0, {
      id: id(state, "stop"),
      label: "Replacement at original meeting point",
      at: replacement.pickup,
      seatId: replacement.id,
      kind: "pickup",
    });
    run.stops.sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
    ledger(
      state,
      "e",
      "TOP_UP",
      replacement.offer.fare,
      `${replacement.id}:fixture-funding`,
    );
    ledger(
      state,
      "e",
      "HOLD",
      replacement.offer.fare,
      `${replacement.id}:hold`,
      replacement,
      run,
    );
    run.notices.push(
      "Compatible replacement accepted the same stop and fare. Existing fares and driver payout protected.",
    );
  }
  const decision = selectDriver(
    { ...state, runs: state.runs.filter((r) => r.id !== run.id) },
    liveSeats(run).map((s) => s.studentId),
    addMinutes(run.starts, -15),
    run.ends,
    run.declined,
  );
  if (!decision.selected) {
    unfulfill(state, run, decision.reason + " All unfulfilled holds released.");
    return;
  }
  for (const seat of liveSeats(run))
    seat.offer.expires = addMinutes(run.starts, -15);
  run.driverId = decision.selected;
  run.rotation = decision;
  run.driverAccepted = undefined;
  run.arrivedAt = undefined;
  run.status = "offered";
  run.notices.push(
    "Replacement offer requires captain acceptance. Existing passenger fares stay locked.",
  );
}
export function transition(
  previous: DemoState,
  command: Command,
  requestKey: string,
): DemoState {
  const fingerprint = JSON.stringify(command);
  if (previous.receipts[requestKey]) {
    requireRule(
      previous.receipts[requestKey] === fingerprint,
      "Request key already used for a different action.",
    );
    return previous;
  }
  const state = structuredClone(previous);
  if (command.type === "topup") {
    requireRule(
      Number.isSafeInteger(command.amount) &&
        command.amount > 0 &&
        command.amount <= 1000000,
      "Top-up must be between 0.001 and 1,000 JOD.",
    );
    ledger(state, "lina", "TOP_UP", command.amount, requestKey);
  } else if (command.type === "plan")
    createPlan(state, structuredClone(command.plan), command.sparse);
  else if (command.type === "policy") {
    const p = command.policy;
    requireRule(
      Number.isInteger(p.cooldownDays) &&
        p.cooldownDays >= 1 &&
        p.cooldownDays <= 30 &&
        Number.isInteger(p.maxMinutes) &&
        p.maxMinutes >= 0 &&
        p.maxMinutes <= 30 &&
        Number.isInteger(p.maxCost) &&
        p.maxCost >= 0,
      "Invalid rotation policy.",
    );
    state.policy = p;
  } else if (command.type === "clock") {
    requireRule(
      Number.isFinite(Date.parse(command.now)) &&
        Date.parse(command.now) >= Date.parse(state.now),
      "Demo clock only moves forward.",
    );
    state.now = command.now;
    expireRuns(state);
  } else if (command.type === "availability") {
    const driver = state.drivers.find((d) => d.id === command.driverId);
    requireRule(driver, "Unknown captain.");
    requireRule(
      !state.runs.some(
        (r) => r.driverId === driver.id && r.status === "dispatched",
      ),
      "Finish the dispatched run before changing availability.",
    );
    driver.available = command.available;
    if (!command.available)
      for (const run of state.runs.filter(
        (r) =>
          r.driverId === driver.id &&
          !["completed", "unfulfilled"].includes(r.status),
      )) {
        run.status = "replacement";
        run.driverAccepted = undefined;
        run.arrivedAt = undefined;
        run.declined.push(driver.id);
        run.notices.push(
          "Captain unavailable. Replacement needs a new driver acceptance.",
        );
      }
  } else {
    const run =
      "runId" in command
        ? state.runs.find((r) => r.id === command.runId)
        : state.runs.find((r) => r.seats.some((s) => s.id === command.seatId));
    requireRule(run, "Journey could not be found.");
    const seat =
      "seatId" in command
        ? run.seats.find((s) => s.id === command.seatId)
        : undefined;
    const driver = state.drivers.find((d) => d.id === run.driverId);
    const now = Date.parse(state.now);
    if (command.type === "accept") {
      requireRule(seat, "Seat not found.");
      if (
        seat.status !== "reserved" &&
        seat.status !== "completed" &&
        seat.status !== "dispatched"
      ) {
        requireRule(
          seat.status === "offered" && now <= Date.parse(seat.offer.expires),
          "This quote has expired or closed. Request a new offer.",
        );
        requireRule(
          ["offered", "accepted"].includes(run.status),
          "This route is being reassigned. Wait for a new offer.",
        );
        if (usesBalance(run)) {
          requireRule(
            wallet(state, seat.studentId).available >= seat.offer.fare,
            "Insufficient available coins. Add funds before reserving.",
          );
          ledger(
            state,
            seat.studentId,
            "HOLD",
            seat.offer.fare,
            `${seat.id}:hold`,
            seat,
            run,
          );
        } else {
          state.payments.push({
            seatId: seat.id,
            runId: run.id,
            amount: seat.offer.fare,
            status: "reserved",
          });
        }
        seat.status = "reserved";
        seat.offer.acceptedAt = state.now;
      }
    } else if (command.type === "driverAccept") {
      if (!run.driverAccepted) {
        requireRule(
          driver?.available &&
            driver.eligible &&
            liveSeats(run).length <= driver.capacity,
          "Captain unavailable or capacity exceeded.",
        );
        requireRule(
          run.status === "offered" &&
            now <=
              Math.min(
                ...liveSeats(run).map((s) => Date.parse(s.offer.expires)),
              ),
          "Offer closed or expired.",
        );
        requireRule(
          run.mode === "PRIVATE" || liveSeats(run).length >= 2,
          "A Shared route needs two compatible seats.",
        );
        requireRule(
          state.live ||
            (run.payout - run.operatingCost >= 500 &&
              liveSeats(run).reduce((n, s) => n + s.offer.fare, 0) -
                run.payout -
                run.platformCost >=
                100),
          "Route economics no longer meet the illustrative contribution minimums.",
        );
        run.driverAccepted = state.now;
        run.status = "accepted";
      }
    } else if (command.type === "evening" || command.type === "final") {
      requireRule(
        seat?.status === "reserved",
        "Reserve your seat before confirming.",
      );
      const opens = Date.parse(checkpoint(run, command.type));
      const closes =
        command.type === "evening"
          ? opens + 4 * 3600000
          : Date.parse(addMinutes(run.starts, -5));
      requireRule(
        now >= opens && now <= closes,
        "This confirmation is outside its response window.",
      );
      requireRule(
        command.type !== "final" ||
          run.confirmationPolicy === "departure" ||
          seat.evening,
        "Confirm the night before first.",
      );
      seat[command.type] = seat[command.type] || state.now;
    } else if (command.type === "cancel") {
      requireRule(seat, "Seat not found.");
      if (!["cancelled", "unfulfilled"].includes(seat.status)) {
        requireRule(
          !["dispatched", "completed"].includes(run.status) &&
            now <
              Date.parse(
                addMinutes(
                  run.starts,
                  run.confirmationPolicy === "departure" ? -5 : -15,
                ),
              ),
          "Self-service cancellation closes before dispatch.",
        );
        release(state, seat, run);
        seat.status = "cancelled";
        if (run.confirmationPolicy === "departure")
          run.stops = run.stops.filter((stop) => stop.seatId !== seat.id);
        if (!(
          run.confirmationPolicy === "departure" &&
          run.mode === "SHARED" &&
          liveSeats(run).length >= 2
        )) {
          run.status = liveSeats(run).length ? "replacement" : "unfulfilled";
          run.driverAccepted = undefined;
          run.arrivedAt = undefined;
        }
        run.notices.push(
          `Seat cancelled. Remaining accepted fares are unchanged. Rematch required before departure. Exposed payout ${money(run.payout)}.`,
        );
      }
    } else if (command.type === "refund") {
      requireRule(
        seat?.status === "completed",
        "Refunds require a completed captured seat.",
      );
      if (!usesBalance(run)) {
        const payment = state.payments.find((p) => p.seatId === seat.id);
        requireRule(
          payment && ["paid", "refunded"].includes(payment.status),
          "Record payment before refunding it.",
        );
        payment.status = "refunded";
      } else
        ledger(
          state,
          seat.studentId,
          "REFUND",
          seat.offer.fare,
          `${seat.id}:refund`,
          seat,
          run,
        );
      seat.refunded = true;
    } else if (command.type === "addSeat") {
      requireRule(
        run.mode === "SHARED" && ["offered", "accepted"].includes(run.status),
        "Only an open Shared route can add a compatible seat.",
      );
      const seats = liveSeats(run);
      requireRule(
        seats.length === 3 && now < Date.parse(addMinutes(run.starts, -30)),
        "This fixture supports adding a fourth seat before the offer cutoff.",
      );
      requireRule(
        driver?.available && driver.capacity >= 4,
        "A four-seat eligible vehicle is required.",
      );
      const fare = tierFare(4);
      for (const current of seats) {
        const excess = seatHeld(state, current) - fare;
        if (excess > 0)
          ledger(
            state,
            current.studentId,
            "RELEASE",
            excess,
            `${current.id}:price-reduction:${current.offer.revision}`,
            current,
            run,
          );
        current.offer = {
          ...current.offer,
          id: id(state, "quote"),
          revision: current.offer.revision + 1,
          fare,
        };
      }
      requireRule(
        now <= Date.parse(confirmationWindow(run, "evening", state.now).closes),
        "New passengers must join before the night-before confirmation closes.",
      );
      const at = addMinutes(run.starts, 9);
      const newSeat: SeatBooking = {
        id: id(state, "seat"),
        studentId: "d",
        runId: run.id,
        mine: false,
        status: "reserved",
        pickup: at,
        windowEnd: at,
        deadline: seats[0].deadline,
        offer: {
          id: id(state, "quote"),
          revision: 1,
          fare,
          expires: addMinutes(run.starts, -30),
          acceptedAt: state.now,
        },
      };
      run.seats.push(newSeat);
      ledger(state, "d", "TOP_UP", fare, `${newSeat.id}:fixture-funding`);
      ledger(state, "d", "HOLD", fare, `${newSeat.id}:hold`, newSeat, run);
      run.stops.splice(run.stops.length - 1, 0, {
        id: id(state, "stop"),
        label: "Compatible fourth meeting point",
        at,
        seatId: newSeat.id,
        kind: "pickup",
      });
      run.payout = 6800;
      run.originalOccupancy = 4;
      run.driverAccepted = undefined;
      run.arrivedAt = undefined;
      run.status = "offered";
      run.notices.push(
        "A fourth compatible applicant accepted. Fares reduced to 2.000 JOD and excess held credit released. Updated route and 6.800 JOD payout require fresh captain consent.",
      );
    } else if (command.type === "decline") {
      requireRule(
        ["offered", "accepted", "replacement"].includes(run.status),
        "This run cannot be declined.",
      );
      run.declined.push(run.driverId);
      run.status = "replacement";
      run.driverAccepted = undefined;
      run.arrivedAt = undefined;
      run.notices.push("Captain declined. Review a replacement.");
    } else if (command.type === "rematch") rematch(state, run);
    else if (command.type === "fail") {
      requireRule(
        !["completed", "dispatched"].includes(run.status),
        "Only an unfulfilled pre-dispatch service may be released.",
      );
      unfulfill(
        state,
        run,
        "Demo scenario ended without an acceptable replacement. Every open seat hold was released.",
      );
    } else if (command.type === "arrive") {
      requireRule(
        run.driverAccepted && run.status === "accepted",
        "Accept the route first.",
      );
      requireRule(
        now >= Date.parse(addMinutes(run.starts, -30)) &&
          now <= Date.parse(run.starts),
        "Report arrival within 30 minutes of pickup.",
      );
      run.arrivedAt ||= state.now;
    } else if (command.type === "payPrivate") {
      requireRule(
        !usesBalance(run) && run.status === "completed",
        "Payment collection requires a completed Private ride.",
      );
      const payment = state.payments.find((p) => p.runId === run.id);
      requireRule(
        payment && ["due", "paid"].includes(payment.status),
        "No collectible payment for this ride.",
      );
      payment.status = "paid";
      payment.paidAt ||= state.now;
      if (!state.payouts.some((p) => p.runId === run.id))
        state.payouts.push({
          runId: run.id,
          driverId: run.driverId,
          amount: run.payout,
        });
    } else if (command.type === "dispatch") {
      if (run.status !== "dispatched" && run.status !== "completed") {
        const seats = liveSeats(run);
        requireRule(
          run.status === "accepted" && run.driverAccepted && driver?.available,
          "An available, accepted captain is required.",
        );
        requireRule(
          now >= Date.parse(addMinutes(run.starts, -15)) &&
            now <= Date.parse(run.starts),
          "Boarding opens 15 minutes before pickup.",
        );
        requireRule(
          run.arrivedAt,
          "Report arrival at the pickup point before boarding.",
        );
        requireRule(
          seats.length <= driver.capacity &&
            (run.mode === "PRIVATE" ? seats.length === 1 : seats.length >= 2),
          "Invalid passenger capacity.",
        );
        requireRule(
          seats.every(
            (s) =>
              s.status === "reserved" &&
              (run.confirmationPolicy === "departure" || s.evening) &&
              s.final &&
              (!usesBalance(run)
                ? state.payments.some(
                    (p) => p.seatId === s.id && p.status === "reserved",
                  )
                : seatHeld(state, s) === s.offer.fare),
          ),
          "Every passenger needs a reserved seat and both confirmations.",
        );
        requireRule(
          seats.every((s) => Date.parse(run.ends) <= Date.parse(s.deadline)),
          "Arrival deadline violated.",
        );
        run.status = "dispatched";
        seats.forEach((s) => (s.status = "dispatched"));
      }
    } else if (command.type === "pickup") {
      requireRule(
        seat?.status === "dispatched" && run.status === "dispatched",
        "Dispatch is required before pickup.",
      );
      requireRule(
        now >= Date.parse(seat.pickup),
        "Advance to this pickup time.",
      );
      const next = run.stops.find(
        (s) =>
          s.kind === "pickup" && s.seatId && !run.pickedUp.includes(s.seatId),
      );
      requireRule(
        run.pickedUp.includes(seat.id) || next?.seatId === seat.id,
        "Follow the ordered pickup sequence.",
      );
      if (!run.pickedUp.includes(seat.id)) run.pickedUp.push(seat.id);
    } else if (command.type === "complete" && run.status !== "completed") {
      requireRule(
        run.status === "dispatched" && now >= Date.parse(run.ends),
        "Dispatch and the arrival checkpoint are required.",
      );
      requireRule(
        liveSeats(run).every((s) => run.pickedUp.includes(s.id)),
        "Record every confirmed passenger pickup before completion.",
      );
      for (const s of liveSeats(run)) {
        if (!usesBalance(run)) {
          const payment = state.payments.find((p) => p.seatId === s.id);
          requireRule(
            payment?.status === "reserved",
            "Private payment reservation missing.",
          );
          payment.status = "due";
        } else {
          requireRule(
            seatHeld(state, s) === s.offer.fare,
            "Completed seat is missing its hold.",
          );
          ledger(
            state,
            s.studentId,
            "CAPTURE",
            s.offer.fare,
            `${s.id}:capture`,
            s,
            run,
          );
        }
        s.status = "completed";
        state.history.push({
          studentId: s.studentId,
          driverId: run.driverId,
          completedAt: state.now,
          runId: run.id,
        });
      }
      if (usesBalance(run) && !state.payouts.some((p) => p.runId === run.id))
        state.payouts.push({
          runId: run.id,
          driverId: run.driverId,
          amount: run.payout,
        });
      run.status = "completed";
    }
  }
  for (const s of state.students) {
    const balance = wallet(state, s.id);
    requireRule(
      balance.available >= 0 && balance.held >= 0,
      "Balance invariant failed. No changes saved.",
    );
  }
  state.receipts[requestKey] = fingerprint;
  state.revision++;
  state.audit.push({
    at: state.now,
    text: `${command.type} · revision ${state.revision}`,
  });
  return state;
}
export function checkpoint(
  run: VehicleRun,
  kind: "evening" | "final" | "dispatch" | "arrival",
) {
  if (kind === "evening") {
    const local = new Date(Date.parse(run.starts) + 10800000);
    local.setUTCDate(local.getUTCDate() - 1);
    return `${local.toISOString().slice(0, 10)}T18:00:00+03:00`;
  }
  return kind === "arrival" ? run.ends : addMinutes(run.starts, -15);
}

export function confirmationWindow(
  run: VehicleRun,
  kind: "evening" | "final",
  now: string,
) {
  const opens = checkpoint(run, kind);
  const closes =
    kind === "evening" ? addMinutes(opens, 240) : addMinutes(run.starts, -5);
  return {
    opens,
    closes,
    available:
      Date.parse(now) >= Date.parse(opens) &&
      Date.parse(now) <= Date.parse(closes),
  };
}
export function validatePlanStep(plan: WeeklyPlan, step: number) {
  if (step === 0) {
    if (!plan.area.trim() || !plan.meeting.trim() || !plan.returnArea.trim())
      throw new Error(
        "Choose your area, meeting point and return destination.",
      );
  } else if (step === 1) {
    validatePlan({
      ...plan,
      sharedConsent: true,
      flexConsent: true,
      maxFare: 3000,
      minGroup: 2,
    });
  } else if (step === 2) {
    if (plan.mode === "SHARED" && !plan.sharedConsent)
      throw new Error("Accept the proposed shared route to continue.");
    if (
      plan.mode === "SHARED" &&
      (!Number.isInteger(plan.maxFare) || plan.maxFare <= 0)
    )
      throw new Error("Enter a positive maximum fare.");
    if (![2, 3, 4].includes(plan.minGroup))
      throw new Error("Choose a group of two to four students.");
    validatePlan({ ...plan, sharedConsent: true, flexConsent: true });
  } else validatePlan(plan);
}

// The server invokes this on its scheduler and before each command/read.
function expireRuns(state: DemoState) {
  for (const run of state.runs) {
    if (["completed", "dispatched", "unfulfilled"].includes(run.status))
      continue;
    const now = Date.parse(state.now),
      seats = liveSeats(run);
    const eveningClose = Date.parse(
      confirmationWindow(run, "evening", state.now).closes,
    );
    const finalClose = Date.parse(
      confirmationWindow(run, "final", state.now).closes,
    );
    if (run.confirmationPolicy === "departure") {
      for (const seat of seats) {
        if (
          (seat.status === "offered" && now > Date.parse(seat.offer.expires)) ||
          (now > finalClose && !seat.final)
        ) {
          release(state, seat, run);
          seat.status = "unfulfilled";
          run.stops = run.stops.filter((stop) => stop.seatId !== seat.id);
        }
      }
      if (liveSeats(run).length < (run.mode === "SHARED" ? 2 : 1))
        unfulfill(
          state,
          run,
          "Not enough confirmed passengers. Reserved coins released; no charge.",
        );
      else if (now > Date.parse(run.starts))
        unfulfill(
          state,
          run,
          "Pickup missed. Reservations released; no charge.",
        );
      continue;
    }
    if (
      run.confirmationPolicy !== "departure" &&
      now > eveningClose &&
      seats.some((s) => s.status === "offered" || !s.evening)
    )
      unfulfill(
        state,
        run,
        "Night-before confirmation missed. Reservations released; no charge.",
      );
    else if (now > finalClose && seats.some((s) => !s.final))
      unfulfill(
        state,
        run,
        "Final confirmation missed. Reservations released; no charge.",
      );
    else if (now > Date.parse(run.starts))
      unfulfill(state, run, "Pickup missed. Reservations released; no charge.");
  }
}
export function advanceTime(previous: DemoState, now: string) {
  const state = structuredClone(previous);
  requireRule(
    Number.isFinite(Date.parse(now)) &&
      Date.parse(now) >= Date.parse(state.now),
    "Clock cannot move backwards.",
  );
  state.now = now;
  const before = JSON.stringify(state.runs);
  expireRuns(state);
  if (JSON.stringify(state.runs) !== before) {
    state.revision++;
    state.audit.push({
      at: now,
      text: "Automatic expiry released unfinished reservations",
    });
  }
  return state;
}
