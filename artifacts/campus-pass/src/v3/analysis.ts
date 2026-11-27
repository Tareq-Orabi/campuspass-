import { tierFare, type RotationPolicy } from "./domain";
export interface Economics {
  gross: number;
  fee: number;
  payout: number;
  driver: number;
  platform: number;
  hourly: number | null;
}
export function economics(
  occupancy: number,
  commission: number,
  cost: number,
  variable: number,
  minutes: number,
): Economics {
  if (
    ![2, 3, 4].includes(occupancy) ||
    ![commission, cost, variable, minutes].every(Number.isFinite) ||
    commission < 0 ||
    commission > 100 ||
    cost < 0 ||
    variable < 0 ||
    minutes <= 0
  )
    throw new Error(
      "Use valid nonnegative assumptions and positive committed minutes.",
    );
  const gross = tierFare(occupancy) * occupancy;
  const fee = Math.round((gross * commission) / 100);
  const payout = gross - fee;
  return {
    gross,
    fee,
    payout,
    driver: payout - cost,
    platform: fee - variable,
    hourly: ((payout - cost) * 60) / minutes,
  };
}
export type Scenario = "Traditional" | "Campus Private" | "Campus Hybrid";
export interface Demand {
  id: string;
  student: number;
  day: number;
  direction: string;
  zone: number;
  pickup: number;
  deadline: number;
  sharedConsent: boolean;
}
export interface ComparisonRun {
  id: string;
  driver: number;
  day: number;
  direction: string;
  seats: Demand[];
  pickup: number;
  end: number;
  emptyKm: number;
  emptyMinutes: number;
  vehicleKm: number;
  fare: number;
  gross: number;
  payout: number;
  driverContribution: number;
  platformContribution: number;
  repeats: number;
  exception: boolean;
  reason: string;
}
export interface ComparisonResult {
  scenario: Scenario;
  inputId: string;
  requested: number;
  runs: ComparisonRun[];
  unserved: Demand[];
  repeatPairs: number;
  exceptions: number;
  policy: RotationPolicy;
}
export function demandFixture(): Demand[] {
  return Array.from({ length: 300 }, (_, i) => {
    const day = Math.floor(i / 60);
    const offset = i % 60;
    const student = offset % 30;
    const direction = offset < 30 ? "Outbound" : "Return";
    const wave = Math.floor(student / 10);
    const pickup =
      (direction === "Outbound" ? 7 : 15) * 60 +
      15 +
      wave * 55 +
      (student % 4) * 3;
    return {
      id: `d${day}-${offset}`,
      student,
      day,
      direction,
      zone: Math.floor((student % 10) / 4),
      pickup,
      deadline: (direction === "Outbound" ? 7 : 15) * 60 + 15 + wave * 55 + 48,
      sharedConsent: student % 5 !== 0,
    };
  });
}
export function compareScenario(
  scenario: Scenario,
  policy: RotationPolicy,
  unavailable: number[] = [],
): ComparisonResult {
  const demand = demandFixture();
  const remaining = [...demand];
  const runs: ComparisonRun[] = [];
  const unserved: Demand[] = [];
  const history = new Map<string, number>();
  for (let s = 0; s < 30; s++) history.set(`${s}:0`, -3);
  const drivers = Array.from({ length: 10 }, (_, id) => ({
    id,
    at: 0,
    day: -1,
    zone: id % 3,
    count: 0,
  }));
  while (remaining.length) {
    const first = remaining.shift()!;
    const seats = [first];
    if (scenario === "Campus Hybrid" && first.sharedConsent)
      for (let i = 0; i < remaining.length && seats.length < 4;) {
        const r = remaining[i];
        if (
          r.sharedConsent &&
          r.day === first.day &&
          r.direction === first.direction &&
          r.zone === first.zone &&
          Math.abs(r.pickup - first.pickup) <= 9
        ) {
          seats.push(r);
          remaining.splice(i, 1);
        } else i++;
      }
    seats.sort((a, b) => a.pickup - b.pickup);
    const pickup = seats[0].pickup;
    const end = seats.at(-1)!.pickup + 25;
    const candidates = drivers
      .filter((d) => !unavailable.includes(d.id))
      .map((d) => {
        const emptyKm = 1 + Math.abs(d.zone - first.zone) * 2;
        const emptyMinutes = 3 + Math.abs(d.zone - first.zone) * 4;
        const repeats = seats.filter((s) => {
          const prior = history.get(`${s.student}:${d.id}`);
          return prior !== undefined && first.day - prior < policy.cooldownDays;
        }).length;
        return { d, emptyKm, emptyMinutes, repeats };
      })
      .filter(
        (c) =>
          (c.d.day !== first.day || c.d.count < 6) &&
          (c.d.day !== first.day || c.d.at + c.emptyMinutes + 5 <= pickup) &&
          seats.every((s) => end <= s.deadline),
      )
      .sort((a, b) => a.emptyMinutes - b.emptyMinutes || a.d.id - b.d.id);
    if (!candidates.length) {
      unserved.push(...seats);
      continue;
    }
    const nearest = candidates[0];
    const feasible = candidates.filter(
      (c) =>
        c.emptyMinutes - nearest.emptyMinutes <= policy.maxMinutes &&
        (c.emptyKm - nearest.emptyKm) * 80 <= policy.maxCost,
    );
    const chosen =
      policy.enabled && scenario !== "Traditional"
        ? [...feasible].sort(
            (a, b) =>
              a.repeats - b.repeats ||
              a.emptyMinutes - b.emptyMinutes ||
              a.d.id - b.d.id,
          )[0]
        : nearest;
    const shared = seats.length > 1;
    const fare =
      scenario === "Traditional"
        ? 5000
        : shared
          ? tierFare(seats.length)
          : 4000;
    const gross = fare * seats.length;
    const fee = Math.round(
      gross *
        (scenario === "Campus Private" ||
        (!shared && scenario === "Campus Hybrid")
          ? 0.1
          : 0.15),
    );
    const payout = gross - fee;
    const cost = (shared ? 2300 : 1200) + Math.round(chosen.emptyKm * 80);
    const variable = shared ? 350 : scenario === "Traditional" ? 200 : 170;
    const exception =
      policy.enabled && scenario !== "Traditional" && chosen.repeats > 0;
    runs.push({
      id: `${scenario}-${runs.length + 1}`,
      driver: chosen.d.id,
      day: first.day,
      direction: first.direction,
      seats,
      pickup,
      end,
      emptyKm: chosen.emptyKm,
      emptyMinutes: chosen.emptyMinutes,
      vehicleKm: 18 + (seats.length - 1) * 1.4 + chosen.emptyKm,
      fare,
      gross,
      payout,
      driverContribution: payout - cost,
      platformContribution: fee - variable,
      repeats: chosen.repeats,
      exception,
      reason: exception
        ? "Recent pair retained within available capacity and cost/time guardrails."
        : policy.enabled && scenario !== "Traditional"
          ? "Least recent pair exposure within the nearest feasible candidates."
          : "Nearest feasible candidate in stable driver order.",
    });
    if (chosen.d.day !== first.day) chosen.d.count = 0;
    chosen.d.day = first.day;
    chosen.d.at = end;
    chosen.d.zone = first.direction === "Outbound" ? 0 : first.zone;
    chosen.d.count++;
    for (const s of seats)
      history.set(`${s.student}:${chosen.d.id}`, first.day);
  }
  return {
    scenario,
    inputId: "campus-v3-demand-1",
    requested: demand.length,
    runs,
    unserved,
    repeatPairs: runs.reduce((n, r) => n + r.repeats, 0),
    exceptions: runs.filter((r) => r.exception).length,
    policy,
  };
}
export const minuteLabel = (minute: number) =>
  `${String(Math.floor(minute / 60)).padStart(2, "0")}:${String(minute % 60).padStart(2, "0")}`;
