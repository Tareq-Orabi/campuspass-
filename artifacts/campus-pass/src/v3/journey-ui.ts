import {
  confirmationWindow,
  liveSeats,
  type DemoState,
  type SeatBooking,
  type VehicleRun,
} from "./domain";

export function studentJourneys(state: DemoState) {
  return state.runs.filter((run) => run.seats.some((seat) => seat.mine));
}
export function upcomingJourneys(state: DemoState) {
  return studentJourneys(state)
    .filter((run) =>
      run.seats.some(
        (seat) =>
          seat.mine &&
          ["offered", "reserved", "dispatched"].includes(seat.status),
      ),
    )
    .sort(
      (a, b) =>
        Number(b.status === "dispatched") - Number(a.status === "dispatched") ||
        Date.parse(a.starts) - Date.parse(b.starts),
    );
}
export function visibleStops(run: VehicleRun) {
  const seats = liveSeats(run);
  return run.stops.filter(
    (stop) => !stop.seatId || seats.some((seat) => seat.id === stop.seatId),
  );
}
export function rideStage(run: VehicleRun, seat?: SeatBooking) {
  if (seat?.status === "cancelled")
    return {
      title: "Booking cancelled",
      detail: "This seat is no longer reserved.",
      step: -1,
    };
  if (run.status === "unfulfilled" || seat?.status === "unfulfilled")
    return {
      title: "A new match is needed",
      detail:
        run.notices.at(-1) ||
        "Review your journeys for the next available option.",
      step: -1,
    };
  if (seat?.status === "completed" || run.status === "completed")
    return {
      title: "You’ve arrived",
      detail: "Your completed journey is saved in your ride history.",
      step: 4,
    };
  if (run.status === "dispatched")
    return {
      title:
        seat && run.pickedUp.includes(seat.id)
          ? "You’re on board"
          : "Boarding in progress",
      detail: "Pickup progress is recorded by your captain.",
      step: 3,
    };
  if (run.arrivedAt)
    return {
      title: "Captain at pickup",
      detail: "Check the vehicle plate and meet at your pinned pickup.",
      step: 2,
    };
  if (run.status === "replacement")
    return {
      title: "Finding a replacement captain",
      detail: "Your journey is being reviewed by operations.",
      step: 1,
    };
  if (seat?.status === "offered" || (!seat && run.status === "offered"))
    return {
      title: "Your ride offer is ready",
      detail: "Review your route and exact fare, then reserve your seat.",
      step: 0,
    };
  return {
    title: seat ? "Your seat is reserved" : "Your assigned route",
    detail: run.driverAccepted
      ? "Your captain has accepted. Keep an eye on your attendance checks."
      : "Waiting for the assigned captain to accept.",
    step: 1,
  };
}
export function actionNeeded(run: VehicleRun, now: string) {
  const seat = run.seats.find((item) => item.mine);
  if (!seat) return false;
  if (seat.status === "offered")
    return Date.parse(seat.offer.expires) > Date.parse(now);
  if (seat.status !== "reserved") return false;
  const phase =
    !seat.evening && run.confirmationPolicy !== "departure"
      ? "evening"
      : !seat.final
        ? "final"
        : null;
  return phase !== null && confirmationWindow(run, phase, now).available;
}

export function pickupStop(run: VehicleRun, seat?: SeatBooking) {
  const stops = visibleStops(run);
  return (
    (seat ? stops.find((stop) => stop.seatId === seat.id) : undefined) ||
    stops.find((stop) => stop.kind === "pickup") ||
    stops[0]
  );
}
